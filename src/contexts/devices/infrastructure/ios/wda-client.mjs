// @ts-check
import { RunnerError } from '../../../../shared/domain/errors.mjs';

const REQUEST_TIMEOUT_MS = 30000;
const LOOPBACK = '127.0.0.1';
const CLOSE_WAIT_MS = 5000;
/** A readiness poll is one cheap request: one that has not answered by now is abandoned, so a hung forward never piles up open connections. */
const STATUS_TIMEOUT_MS = 2000;

/**
 * The HTTP side of one WebDriverAgent running on this computer (the Simulator shares the host's network). Endpoints are the ones
 * of the pinned version: `/status`, `/source?format=json`, `/wda/screen`, `/wda/activeAppInfo`, and under a session
 * `/wda/tap`, `/wda/touchAndHold`, `/actions`, `/wda/keys`, `/wda/pressButton`, `/orientation`, `/element/active`, `/element/:id/clear`.
 * Every coordinate is in points. A WDA that does not answer is `WDA_UNAVAILABLE`; one that refuses a command is `DEVICE_OPERATION_FAILED` with its own words.
 * @param {{ port: number, fetchImpl?: typeof fetch, timeoutMs?: number }} deps
 */
export function createWdaClient({ port, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS }) {
  const base = `http://${LOOPBACK}:${port}`;
  /** @type {string | undefined} */
  let sessionId;
  /** What this agent was told: a session opened again (WDA lost it) starts from WDA's defaults. @type {Record<string, unknown>} */
  let told = {};

  /** What WDA is still answering: its automation session must not be torn down under a query it is in the middle of (the Simulator's SpringBoard can crash on it). @type {Set<Promise<unknown>>} */
  const inflight = new Set();
  const call = (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body, /** @type {number} */ limitMs = timeoutMs) => {
    const running = send(method, path, body, limitMs);
    inflight.add(running);
    const done = () => { inflight.delete(running); };
    running.then(done, done);
    return running;
  };
  async function send(/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body, /** @type {number} */ limitMs) {
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, { method, signal: AbortSignal.timeout(limitMs), ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    } catch (error) { throw new RunnerError('WDA_UNAVAILABLE', { reason: 'o agente do iOS não respondeu', ...(/** @type {any} */ (error)?.name === 'TimeoutError' ? { maybeSent: true } : {}) }); }
    /** @type {any} */
    let payload;
    try { payload = await response.json(); } catch { throw new RunnerError('WDA_UNAVAILABLE', { reason: 'o agente do iOS respondeu algo ilegível', maybeSent: true }); }
    const value = payload?.value;
    if (!response.ok || value?.error) {
      const message = String(value?.message ?? value?.error ?? `HTTP ${response.status}`);
      throw Object.assign(new RunnerError('DEVICE_OPERATION_FAILED', { reason: message.split('\n')[0].slice(0, 200) }), { wdaError: value?.error });
    }
    return value;
  }

  async function session() {
    if (sessionId) return sessionId;
    const created = await call('POST', '/session', { capabilities: { alwaysMatch: {} } });
    sessionId = created?.sessionId;
    if (!sessionId) throw new RunnerError('WDA_UNAVAILABLE', { reason: 'o agente do iOS não abriu uma sessão' });
    if (Object.keys(told).length) await call('POST', `/session/${sessionId}/appium/settings`, { settings: told }).catch(() => {});
    return sessionId;
  }

  /** A command that needs the session; a session WDA lost (it restarted) is opened again once. */
  async function inSession(/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body) {
    try { return await call(method, `/session/${await session()}${path}`, body); }
    catch (error) {
      if (/** @type {any} */ (error)?.wdaError !== 'invalid session id') throw error;
      sessionId = undefined;
      return call(method, `/session/${await session()}${path}`, body);
    }
  }

  async function activeId() {
    const active = await inSession('GET', '/element/active');
    return active?.ELEMENT ?? active?.['element-6066-11e4-a52e-4f735466cecf'];
  }

  return {
    port,
    /** Ends WDA's session: the agent lets go of the app it drives before whatever hosts it goes away. */
    async close() {
      const id = sessionId; sessionId = undefined;
      await Promise.race([Promise.allSettled([...inflight]), new Promise(resolve => setTimeout(resolve, CLOSE_WAIT_MS))]);
      if (id) await call('DELETE', `/session/${id}`);
    },
    /** Whether the phone's screen is locked. */
    locked: async () => (await call('GET', '/wda/locked')) === true,
    /** Unlocks a phone that has no passcode; with one it changes nothing. */
    unlock: () => call('POST', '/wda/unlock'),
    /** The system alert in front (SpringBoard's too: tracking, permissions) as `{ text, buttons }`, or null when there is none: the text is asked first, so a screen without alert costs one request. */
    async alert() {
      try {
        const text = await inSession('GET', '/alert/text');
        const buttons = await inSession('GET', '/wda/alert/buttons');
        return { text: String(text ?? ''), buttons: Array.isArray(buttons) ? buttons.map(String) : [] };
      } catch (error) {
        if (/** @type {any} */ (error)?.wdaError === 'no such alert') return null;
        throw error;
      }
    },
    alertTap: (/** @type {string} */ name) => inSession('POST', '/alert/accept', { name }),
    status: () => call('GET', '/status', undefined, Math.min(STATUS_TIMEOUT_MS, timeoutMs)),
    /** `{ scale, w, h }`: pixels per point and the screen size in points in the current orientation. */
    async screen() {
      const value = await call('GET', '/wda/screen');
      return { scale: Number(value?.scale) || 1, w: Number(value?.screenSize?.width) || 0, h: Number(value?.screenSize?.height) || 0 };
    },
    /** Both ask inside the session: only there WDA knows which app it was told to prefer. */
    source: () => inSession('GET', '/source?format=json'),
    /** The screen as a base64 PNG, in pixels (a real iPhone has no `simctl io`). */
    screenshot: () => call('GET', '/screenshot'),
    async activeApp() { const value = await inSession('GET', '/wda/activeAppInfo'); return { bundleId: String(value?.bundleId ?? ''), name: String(value?.name ?? '') }; },
    tap: (/** @type {number} */ x, /** @type {number} */ y) => inSession('POST', '/wda/tap', { x, y }),
    touchAndHold: (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ seconds) => inSession('POST', '/wda/touchAndHold', { x, y, duration: seconds }),
    /** One finger along `points` (`{ x, y, t }`: points of the screen and milliseconds since it touched): one W3C action, so WDA plays the real path, speed and pauses instead of its own default drag. */
    gesture(/** @type {{ x: number, y: number, t: number }[]} */ points) {
      const [first, ...rest] = points;
      const finger = [{ type: 'pointerMove', duration: 0, x: first.x, y: first.y }, { type: 'pointerDown', button: 0 },
        ...rest.map((point, at) => ({ type: 'pointerMove', duration: Math.max(0, Math.round(point.t - points[at].t)), x: point.x, y: point.y })), { type: 'pointerUp', button: 0 }];
      return inSession('POST', '/actions', { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: finger }] });
    },
    /** Hides the keyboard with a key that only closes it (never Return, Go or Search, which send what was typed). */
    dismissKeyboard: () => inSession('POST', '/wda/keyboard/dismiss', { keyNames: ['Hide keyboard', 'Done'] }),
    keys: (/** @type {string} */ text) => inSession('POST', '/wda/keys', { value: [text] }),
    /** WDA's own settings, such as the live screen's quality and frame rate. */
    async settings(/** @type {Record<string, unknown>} */ values) { await inSession('POST', '/appium/settings', { settings: values }); told = { ...told, ...values }; },
    /** iOS's own reading of the phone's battery. */
    battery: () => inSession('GET', '/wda/batteryInfo'),
    pressButton: (/** @type {string} */ name) => inSession('POST', '/wda/pressButton', { name }),
    /** The app at the top of the screen, whatever the agent was told to prefer (asked outside the session): a notification banner answers as the system, not as the app under it. */
    appOnTop: async () => String((await call('GET', '/wda/activeAppInfo'))?.bundleId ?? ''),
    /** The field that has the keyboard, with its place in points; null when none has. */
    async activeField() { const id = await activeId(); return id ? { id, rect: await inSession('GET', `/element/${id}/rect`) } : null; },
    /** What the field shows, to compare only: a password comes as dots and is never told. */
    fieldValue: async (/** @type {string} */ id) => String(await inSession('GET', `/element/${id}/attribute/value`) ?? ''),
    /** Empties the field that has the keyboard. */
    async clearActive() {
      const id = await activeId();
      if (!id) throw new RunnerError('DEVICE_OPERATION_FAILED', { reason: 'nenhum campo está com o teclado aberto' });
      await inSession('POST', `/element/${id}/clear`, {});
    },
  };
}
