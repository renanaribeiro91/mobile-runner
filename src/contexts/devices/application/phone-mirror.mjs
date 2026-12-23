// @ts-check
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { MAX_MIRRORED } from '../domain/mirrored-phones.constants.mjs';
import { controlAllowed } from '../domain/control-switch.mjs';
import { needsAutomator, phonesMeant } from '../domain/mirrored-phones.mjs';
import { latestImageFirst, startControlScreen } from './control-screen.mjs';

/** @typedef {import('../domain/mirrored-phones.mjs').Phone} Phone */
/** @typedef {{ stop: () => void }} Stream */
/** @typedef {{ screen: () => Promise<any>, stop: (options?: { keep?: boolean }) => Promise<unknown> | void }} PhoneAgent */
/** @typedef {{ reason?: string, detail?: string, painted?: boolean, moved?: boolean }} Ending */
/** @typedef {{ phone: Phone, stopped: boolean, agent?: PhoneAgent, finish?: (ending: Ending) => void, wake?: () => void }} Shown */

const RETRY_MS = [500, 1000, 2000, 4000, 5000];
/** A phone that is there and still gives no picture this many times in a row has a cause the person must see. */
const TRIES = 3;

/**
 * The real phones shown side by side, with no project and no session. Each one lives alone: one that drops keeps its place and comes back by itself while the other goes on.
 * The picture comes from the same streams a session uses. An iPhone runs a single agent: while a session has one there the mirror looks through it (`sessionAgent`), and `handOver` gives
 * the mirror's own agent to a session that starts, so two never compete for the phone.
 * The automator opens on an iPhone only while the switch of this page allows it (`controlForAll` is the general one); without it the phone keeps its place and says so.
 * `askWindow` runs in the window what a button there does, so the agent and the person get the same result.
 * @param {{ list: () => Promise<Phone[]>, androidStream: (id: string, emit: (frame: any) => void) => Promise<Stream>, sessionAgent: (id: string) => PhoneAgent | undefined, createAgent: (id: string) => PhoneAgent, controlForAll: () => boolean,
 *   agentStream: (options: any) => Stream, mirroringStream: (emit: (frame: any) => void) => Stream, post: (id: string, frame: any) => void, askWindow: (request: { action: string, device?: string }) => Promise<any>, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function createPhoneMirror({ list, androidStream, sessionAgent, createAgent, controlForAll, agentStream, mirroringStream, post, askWindow, wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref()) }) {
  /** @type {Map<string, Shown>} */
  const shown = new Map();
  /** What the last look found: showing a phone the person has just seen in the list does not look again. @type {Phone[]} */
  let seen = [];
  /** Every phone that was ready once: one that is away when its page comes back is waited for. @type {Map<string, Phone>} */
  const known = new Map();
  /** What the person chose on this page's own switch. @type {boolean | undefined} */
  let chosen;
  const allowed = () => controlAllowed(chosen, controlForAll());
  const waitsForSwitch = (/** @type {Shown} */ entry) => needsAutomator(entry.phone) && !allowed() && !sessionAgent(entry.phone.id);
  const switchState = () => ({ enabled: allowed(), declined: chosen === false });
  const look = async () => { seen = await list(); for (const phone of seen) if (phone.ready) known.set(phone.id, phone); return seen; };

  /** @param {Shown} entry @param {(frame: any) => void} emit @returns {Promise<Stream>} */
  async function open(entry, emit) {
    const { id, platform, via } = entry.phone;
    if (platform === 'android') return androidStream(id, emit);
    if (via === 'mirroring') return mirroringStream(emit);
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
      await pause(entry, RETRY_MS[Math.min(looks, RETRY_MS.length - 1)]);
    }
  }

  /** @param {Shown} entry @param {boolean} away */
  async function keep(entry, away) {
    let failures = 0;
    if (away) await comeBack(entry);
    while (!entry.stopped) {
      if (waitsForSwitch(entry)) {
        post(entry.phone.id, { kind: 'off', text: 'Para mostrar a tela do iPhone, o Runner abre nele o automatizador, que está desligado.' });
        await new Promise(resolve => { entry.wake = () => resolve(undefined); });
        continue;
      }
      const ending = await show(entry);
      if (entry.stopped) return;
      if (ending.moved) continue;
      failures = ending.painted ? 0 : failures + 1;
      if (failures >= TRIES) {
        release(entry);
        post(entry.phone.id, { kind: 'end', reason: ending.reason, detail: ending.detail });
        return;
      }
      post(entry.phone.id, { kind: 'lost' });
      await pause(entry, RETRY_MS[failures]);
      await comeBack(entry);
    }
  }

  /** @param {Shown} entry */
  function release(entry) {
    entry.stopped = true;
    if (shown.get(entry.phone.id) === entry) shown.delete(entry.phone.id);
    entry.wake?.(); entry.finish?.({});
    const agent = entry.agent;
    entry.agent = undefined;
    void Promise.resolve(agent?.stop()).catch(() => {});
  }

  /** The switch changed, here or the general one: every iPhone on the page starts or lets go of the automator. */
  function applyControl() {
    for (const entry of shown.values()) {
      if (entry.agent && waitsForSwitch(entry)) letGo(entry, { keep: false });
      else entry.wake?.();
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
      if (action === 'show' && usable.some(phone => needsAutomator(phone) && !sessionAgent(phone.id))) {
        if (chosen === false) throw new RunnerError('MIRROR_CONTROL_OFF');
        chosen = true;
      }
      let answer;
      for (const phone of usable) answer = await askWindow({ action, device: phone.id });
      return answer;
    },
    async phones() {
      const phones = await look();
      // Whoever asks again was told a phone came or went: one that is waiting to come back looks now.
      for (const entry of shown.values()) entry.wake?.();
      return { limit: MAX_MIRRORED, phones, control: switchState() };
    },
    applyControl,
    /** This page's own switch: sets it when `enabled` is given, and says how it is. @param {boolean} [enabled] */
    agentControl(enabled) {
      if (enabled !== undefined) { chosen = enabled; applyControl(); }
      return switchState();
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
