// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { MAX_MIRRORED } from '../../domain/mirroring/mirrored-phones.constants.mjs';
import { iphoneView } from '../../domain/identity/iphone-view.mjs';
import { lostFrame, retryIn } from '../../domain/screen/picture-retries.mjs';
import { TRIES } from '../../domain/screen/picture-retries.constants.mjs';
import { phonesMeant } from '../../domain/mirroring/mirrored-phones.mjs';
import { latestImageFirst, startControlScreen } from '../session/control-screen.mjs';

/** @typedef {import('../../domain/mirroring/mirrored-phones.mjs').Phone} Phone */
/** @typedef {{ stop: () => void }} Stream */
/** @typedef {{ screen: () => Promise<any>, stop: (options?: { keep?: boolean }) => Promise<unknown> | void }} PhoneAgent */
/** @typedef {{ reason?: string, detail?: string, painted?: boolean, moved?: boolean }} Ending */
/** @typedef {{ phone: Phone, stopped: boolean, automatorFailed?: boolean, view?: import('../../domain/identity/iphone-view.mjs').IphoneView, agent?: PhoneAgent, finish?: (ending: Ending) => void, wake?: () => void }} Shown */

/**
 * The real phones shown side by side, with no project and no session. Each one lives alone: one that drops keeps its place and comes back by itself while the other goes on.
 * The picture comes from the same streams a session uses. An iPhone runs a single agent: while a session has one there the mirror looks through it (`sessionAgent`), and `handOver` gives
 * the mirror's own agent to a session that starts, so two never compete for the phone.
 * How an iPhone is seen is decided here (iphone-view.mjs), never asked: the cable, else the automator while the switch of Agents allows it (`automatorAllowed`) or a session has it open, and Apple's app otherwise.
 * `askWindow` runs in the window what a button there does, so the agent and the person get the same result.
 * @param {{ list: () => Promise<Phone[]>, androidStream: (id: string, emit: (frame: any) => void) => Promise<Stream>, sessionAgent: (id: string) => PhoneAgent | undefined, createAgent: (id: string) => PhoneAgent, cableStream: (name: string, emit: (frame: any) => void) => Stream,
 *   agentStream: (options: any) => Stream, mirroringStream: (emit: (frame: any) => void) => Stream, post: (id: string, frame: any) => void, askWindow: (request: { action: string, device?: string }) => Promise<any>, automatorAllowed?: () => boolean, reach?: (id: string) => Promise<boolean>, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function createPhoneMirror({ list, androidStream, sessionAgent, createAgent, cableStream, agentStream, mirroringStream, post, askWindow, reach = async () => false, automatorAllowed = () => true, wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref()) }) {
  /** @type {Map<string, Shown>} */
  const shown = new Map();
  /** What the last look found: showing a phone the person has just seen in the list does not look again. @type {Phone[]} */
  let seen = [];
  /** Every phone that was ready once: one that is away when its page comes back is waited for. @type {Map<string, Phone>} */
  const known = new Map();
  const appleTaken = (/** @type {Shown} */ entry) => [...shown.values()].some(other => other !== entry && other.view === 'mirroring');
  const viewOf = (/** @type {Shown} */ entry) => iphoneView({ connection: entry.phone.connection, automatorOff: entry.automatorFailed || !(automatorAllowed() || sessionAgent(entry.phone.id)) });
  const look = async () => { seen = await list(); for (const phone of seen) if (phone.ready) known.set(phone.id, phone); return seen; };

  /** @param {Shown} entry @param {(frame: any) => void} emit @returns {Promise<Stream>} */
  async function open(entry, emit) {
    const { id, platform, name } = entry.phone;
    if (platform === 'android') return androidStream(id, emit);
    if (entry.view === 'cable') return cableStream(name, emit);
    if (entry.view === 'mirroring') return mirroringStream(emit);
    return startControlScreen({ source: () => (sessionAgent(id) ?? (entry.agent ??= createAgent(id))).screen(), stream: agentStream, emit, ...(appleTaken(entry) ? {} : { other: mirroringStream }) });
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
      await pause(entry, retryIn(looks));
    }
  }

  /** @param {Shown} entry @param {boolean} away */
  async function keep(entry, away) {
    let failures = 0;
    if (away) await comeBack(entry);
    while (!entry.stopped) {
      if (entry.phone.platform === 'ios') entry.view = viewOf(entry);
      // Apple's app shows one iPhone: the other would appear under the wrong name.
      if (entry.view === 'mirroring' && appleTaken(entry)) {
        entry.view = undefined;
        post(entry.phone.id, { kind: 'lost', text: 'Conecte o cabo para ver este iPhone: sem cabo, só um aparece por vez.' });
        await pause(entry, retryIn(failures++));
        continue;
      }
      const ending = await show(entry);
      if (entry.stopped) return;
      if (ending.moved) continue;
      failures = ending.painted ? 0 : failures + 1;
      // An automator that does not open gives its place to Apple's app, unless that one is with another phone: it would show the wrong one.
      if (failures >= TRIES && entry.view === 'automator') entry.automatorFailed = !appleTaken(entry);
      post(entry.phone.id, lostFrame(failures, ending));
      await pause(entry, retryIn(failures));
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

  /** The switch of Agents changed: an iPhone seen the way it no longer allows is shown the other way. */
  function followSwitch() {
    for (const entry of shown.values()) {
      if (entry.phone.platform !== 'ios') continue;
      if (automatorAllowed()) entry.automatorFailed = false;
      if (entry.finish && entry.view !== viewOf(entry)) letGo(entry, { keep: false }); else entry.wake?.();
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
    followSwitch,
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
    /** @param {string} id */
    async start(id) {
      const there = seen.find(item => item.id === id && item.ready) ?? (await look()).find(item => item.id === id);
      const phone = there?.ready ? there : known.get(id) ?? there;
      if (!phone) throw new RunnerError('DEVICE_UNREACHABLE');
      if (!phone.ready) throw new RunnerError('VIEW_UNAVAILABLE', { reason: phone.missing });
      const before = shown.get(id);
      if (before) release(before);
      if (shown.size >= MAX_MIRRORED) throw new RunnerError('MIRROR_LIMIT', { limit: MAX_MIRRORED });
      /** @type {Shown} */
      const entry = { phone, stopped: false };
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
