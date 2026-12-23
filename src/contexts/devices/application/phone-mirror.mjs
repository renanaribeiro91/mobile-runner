// @ts-check
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { MAX_MIRRORED } from '../domain/mirrored-phones.constants.mjs';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { iphoneView } from '../domain/iphone-view.mjs';
import { phonesMeant } from '../domain/mirrored-phones.mjs';
import { latestImageFirst, startControlScreen } from './control-screen.mjs';

/** @typedef {import('../domain/mirrored-phones.mjs').Phone} Phone */
/** @typedef {{ stop: () => void }} Stream */
/** @typedef {{ screen: () => Promise<any>, stop: (options?: { keep?: boolean }) => Promise<unknown> | void }} PhoneAgent */
/** @typedef {{ reason?: string, detail?: string, painted?: boolean, moved?: boolean }} Ending */
/** @typedef {{ phone: Phone, stopped: boolean, automator: boolean, view?: import('../domain/iphone-view.mjs').IphoneView, agent?: PhoneAgent, finish?: (ending: Ending) => void, wake?: () => void }} Shown */

const RETRY_MS = [500, 1000, 2000, 4000, 5000];
/** A phone that is there and still gives no picture this many times in a row has a cause the person must see; the page keeps trying all the same. */
const TRIES = 3;
/** What only the person can solve: said at the first time. */
const CAUSES = new Set(['IPHONE_CABLE_PERMISSION', 'IPHONE_CABLE_SAME_NAME']);
const causeOf = (/** @type {Ending} */ { reason, detail }) => `${/** @type {Record<string, string>} */ (errorMessages)[reason ?? ''] ?? errorMessages.SCREEN_STREAM_FAILED}${detail ? ` Motivo: ${detail}.` : ''}`;

/**
 * The real phones shown side by side, with no project and no session. Each one lives alone: one that drops keeps its place and comes back by itself while the other goes on.
 * The picture comes from the same streams a session uses. An iPhone runs a single agent: while a session has one there the mirror looks through it (`sessionAgent`), and `handOver` gives
 * the mirror's own agent to a session that starts, so two never compete for the phone.
 * Seeing a phone never opens the automator (iphone-view.mjs): the person may ask for it on one phone (`start` with `automator`), when Apple's app is already showing another.
 * `askWindow` runs in the window what a button there does, so the agent and the person get the same result.
 * @param {{ list: () => Promise<Phone[]>, androidStream: (id: string, emit: (frame: any) => void) => Promise<Stream>, sessionAgent: (id: string) => PhoneAgent | undefined, createAgent: (id: string) => PhoneAgent, cableStream: (name: string, emit: (frame: any) => void) => Stream,
 *   agentStream: (options: any) => Stream, mirroringStream: (emit: (frame: any) => void) => Stream, post: (id: string, frame: any) => void, askWindow: (request: { action: string, device?: string }) => Promise<any>, reach?: (id: string) => Promise<boolean>, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function createPhoneMirror({ list, androidStream, sessionAgent, createAgent, cableStream, agentStream, mirroringStream, post, askWindow, reach = async () => false, wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref()) }) {
  /** @type {Map<string, Shown>} */
  const shown = new Map();
  /** What the last look found: showing a phone the person has just seen in the list does not look again. @type {Phone[]} */
  let seen = [];
  /** Every phone that was ready once: one that is away when its page comes back is waited for. @type {Map<string, Phone>} */
  const known = new Map();
  const viewOf = (/** @type {Shown} */ entry) => iphoneView({ connection: entry.phone.connection, automator: entry.automator || Boolean(sessionAgent(entry.phone.id)),
    mirroringBusy: [...shown.values()].some(other => other !== entry && other.view === 'mirroring') });
  const look = async () => { seen = await list(); for (const phone of seen) if (phone.ready) known.set(phone.id, phone); return seen; };

  /** @param {Shown} entry @param {(frame: any) => void} emit @returns {Promise<Stream>} */
  async function open(entry, emit) {
    const { id, platform, name } = entry.phone;
    if (platform === 'android') return androidStream(id, emit);
    if (entry.view === 'cable') return cableStream(name, emit);
    if (entry.view === 'mirroring') return mirroringStream(emit);
    emit({ kind: 'wait', text: 'o automatizador está abrindo no iPhone; pelo Wi-Fi pode levar cerca de um minuto' });
    return startControlScreen({ source: () => (sessionAgent(id) ?? (entry.agent ??= createAgent(id))).screen(), stream: agentStream, emit });
  }

  /** Shows the phone until its picture ends. @param {Shown} entry @returns {Promise<Ending>} */
  function show(entry) {
    return new Promise(resolve => {
      /** @type {Stream | undefined} */
      let stream;
      let over = false, painted = false;
      const emit = latestImageFirst(frame => post(entry.phone.id, frame));
      const finish = (/** @type {Ending} */ ending) => {
        if (over) return;
        over = true; entry.finish = undefined;
        stream?.stop(); emit.stop();
        resolve({ painted, ...ending });
      };
      entry.finish = finish;
      open(entry, frame => {
        if (over) return;
        if (frame.kind === 'end') { finish({ reason: frame.reason, detail: frame.detail }); return; }
        if (frame.kind === 'image' || frame.kind === 'h264') painted = true;
        emit(frame.kind === 'meta' ? { ...frame, interactive: false } : frame);
      }).then(opened => { stream = opened; if (over) opened.stop(); }, error => finish({ reason: error?.code ?? 'SCREEN_STREAM_FAILED', detail: error?.details?.reason }));
    });
  }

  const pause = (/** @type {Shown} */ entry, /** @type {number} */ ms) => Promise.race([wait(ms), new Promise(resolve => { entry.wake = () => resolve(undefined); })]);

  /** Waits for a phone that dropped to be there again, saying what it lacks meanwhile. @param {Shown} entry */
  async function comeBack(entry) {
    for (let looks = 0; !entry.stopped; looks++) {
      const found = (await look().catch(() => /** @type {Phone[]} */ ([]))).find(phone => phone.id === entry.phone.id);
      if (found?.ready) { entry.phone = found; return; }
      post(entry.phone.id, { kind: 'lost', ...(found?.missing ? { text: found.missing } : {}) });
      if (!found && entry.phone.platform === 'android' && await reach(entry.phone.id).catch(() => false)) continue;
      await pause(entry, RETRY_MS[Math.min(looks, RETRY_MS.length - 1)]);
    }
  }

  /** @param {Shown} entry @param {boolean} away */
  async function keep(entry, away) {
    let failures = 0, worked = false;
    if (away) await comeBack(entry);
    while (!entry.stopped) {
      if (entry.phone.platform === 'ios') entry.view = viewOf(entry);
      if (entry.view === 'choose') {
        post(entry.phone.id, { kind: 'off', text: 'O app da Apple mostra um iPhone por vez, e já está com outro. Conecte o cabo deste iPhone e a tela aparece sozinha. Sem cabo, use o automatizador, um app que o Runner abre nele.' });
        await new Promise(resolve => { entry.wake = () => resolve(undefined); });
        entry.phone = seen.find(phone => phone.id === entry.phone.id && phone.ready) ?? entry.phone;
        continue;
      }
      const ending = await show(entry);
      if (entry.stopped) return;
      if (ending.moved) continue;
      failures = ending.painted ? 0 : failures + 1;
      worked ||= Boolean(ending.painted);
      // An automator that never opened is built and signed at each try: a cause that repeats waits for the person. A picture that was there once is asked for until it is back.
      if (failures >= TRIES && entry.view === 'automator' && !worked) {
        release(entry);
        post(entry.phone.id, { kind: 'end', reason: ending.reason, detail: ending.detail });
        return;
      }
      post(entry.phone.id, { kind: 'lost', ...(failures >= TRIES || CAUSES.has(ending.reason ?? '') ? { text: causeOf(ending) } : {}) });
      await pause(entry, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      await comeBack(entry);
    }
  }

  /** @param {Shown} entry */
  function release(entry) {
    entry.stopped = true;
    if (shown.get(entry.phone.id) === entry) shown.delete(entry.phone.id);
    entry.wake?.(); entry.finish?.({});
    // Apple's app is free again: the phone that was waiting for it takes it.
    if (entry.view === 'mirroring') for (const other of shown.values()) other.wake?.();
    const agent = entry.agent;
    entry.agent = undefined;
    void Promise.resolve(agent?.stop()).catch(() => {});
  }

  /** A phone whose cable was plugged or pulled is shown at once the way it can be seen now. */
  function followConnections() {
    for (const entry of shown.values()) {
      const now = seen.find(phone => phone.id === entry.phone.id && phone.ready);
      if (now && now.connection !== entry.phone.connection) { entry.phone = now; if (entry.finish) { letGo(entry, { keep: false }); continue; } }
      entry.wake?.();
    }
  }

  /** Ends the page's own agent on this phone and opens its picture again the way it can be shown now. @param {Shown} entry @param {{ keep?: boolean }} [options] */
  function letGo(entry, options) {
    const agent = entry.agent;
    entry.agent = undefined;
    void Promise.resolve(agent?.stop(options)).catch(() => {});
    entry.finish?.({ moved: true });
  }

  const naming = (/** @type {Phone[]} */ phones) => phones.map(phone => `${phone.name}${phone.missing ? ` (${phone.missing})` : ''}`).join('; ');

  return {
    /** What the agent asks for: `show`, `hide`, `capture`, `record_start` or `record_stop`. @param {{ action: string, device?: string }} request */
    async control({ action, device }) {
      if (action !== 'show' && action !== 'hide') return askWindow({ action });
      const phones = await look();
      // One that dropped is on the screen and no longer in the list: it can still be taken off.
      const known = action === 'hide' ? [...new Map([...phones, ...[...shown.values()].map(entry => entry.phone)].map(phone => [phone.id, phone])).values()] : phones;
      const meant = phonesMeant(known, device);
      const usable = action === 'hide' ? meant : meant.filter(phone => phone.ready);
      if (!usable.length && action === 'hide') throw new RunnerError('MIRROR_EMPTY');
      if (!usable.length) throw new RunnerError('MIRROR_PHONE_NOT_READY', { reason: phones.length ? `Celulares encontrados: ${naming(phones)}.` : 'Nenhum celular encontrado: ligue pelo cabo ou use um já autorizado na mesma rede Wi-Fi.' });
      if (action === 'show' && usable.length > MAX_MIRRORED) throw new RunnerError('MIRROR_CHOICE_NEEDED', { reason: `Diga qual espelhar (até ${MAX_MIRRORED}): ${naming(usable)}.` });
      let answer;
      for (const phone of usable) answer = await askWindow({ action, device: phone.id });
      return answer;
    },
    async phones() {
      const phones = await look();
      // Whoever asks again was told a phone came or went: one that is waiting to come back looks now.
      followConnections();
      return { limit: MAX_MIRRORED, phones };
    },
    /** @param {string} id @param {{ automator?: boolean }} [options] */
    async start(id, { automator = false } = {}) {
      const there = seen.find(item => item.id === id && item.ready) ?? (await look()).find(item => item.id === id);
      const phone = there?.ready ? there : known.get(id) ?? there;
      if (!phone) throw new RunnerError('DEVICE_UNREACHABLE');
      if (!phone.ready) throw new RunnerError('VIEW_UNAVAILABLE', { reason: phone.missing });
      const before = shown.get(id);
      if (before) release(before);
      if (shown.size >= MAX_MIRRORED) throw new RunnerError('MIRROR_LIMIT', { limit: MAX_MIRRORED });
      /** @type {Shown} */
      const entry = { phone, stopped: false, automator };
      shown.set(id, entry);
      void keep(entry, !there?.ready);
    },
    /** @param {string} id */
    stop(id) { const entry = shown.get(id); if (entry) release(entry); },
    stopAll() { for (const entry of [...shown.values()]) release(entry); },
    /** @param {string} id */
    has: id => shown.has(id),
    /** A session is about to open its own agent on this phone. @param {string} id */
    handOver(id) {
      const entry = shown.get(id);
      if (entry?.agent) letGo(entry); else entry?.wake?.();
    },
  };
}
