// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

const REQUEST_TIMEOUT_MS = 30000;
const LOOPBACK = '127.0.0.1';
const CLOSE_WAIT_MS = 5000;

/**
 * Requests to one WebDriverAgent and its automation session. An agent that does not answer is `WDA_UNAVAILABLE`; one that refuses a command is
 * `DEVICE_OPERATION_FAILED` with its own words.
 * @param {{ port: number, fetchImpl?: typeof fetch, timeoutMs?: number }} deps
 */
export function createWdaHttp({ port, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS }) {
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

  return {
    call, inSession,
    /** Ends WDA's session: the agent lets go of the app it drives before whatever hosts it goes away. */
    async close() {
      const id = sessionId; sessionId = undefined;
      await Promise.race([Promise.allSettled([...inflight]), new Promise(resolve => setTimeout(resolve, CLOSE_WAIT_MS))]);
      if (id) await call('DELETE', `/session/${id}`);
    },
    /** WDA's own settings, such as the live screen's quality and frame rate. */
    async settings(/** @type {Record<string, unknown>} */ values) { await inSession('POST', '/appium/settings', { settings: values }); told = { ...told, ...values }; },
  };
}
