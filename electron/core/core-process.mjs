// @ts-check
import { ipcError } from '../ipc/channels/ipc-error.mjs';
import { RESTART_WINDOW_MS, RESTARTS, DEFAULT_TIMEOUT_MS, SHUTDOWN_MS } from './core-process.constants.mjs';

const recordFailure = (/** @type {string} */ channel, /** @type {number} */ startedAt, /** @type {string} */ code) => console.error(`[runner-ipc] channel=${channel} durationMs=${Date.now() - startedAt} code=${code}`);

/**
 * The process that does the work: started, asked, and started again when it falls (three times in a minute; after that the screen is told it does not come back).
 * @param {{ fork: () => any, timeouts: Record<string, number>, onMessage: (message: any, child: any) => void, onExit: () => void, emit: (message: object) => void }} deps
 */
export function createCoreProcess({ fork, timeouts, onMessage, onExit, emit }) {
  /** @type {any} */
  let core = null;
  let nextId = 0, leaving = false;
  /** @type {Map<number, { resolve: (value?: any) => void, reject: (error: any) => void, timer: any, channel: string, startedAt: number }>} */
  const pending = new Map();
  /** @type {number[]} */
  const restarts = [];

  function settle(/** @type {any} */ message) {
    const call = pending.get(message.id);
    if (!call) return;
    clearTimeout(call.timer); pending.delete(message.id);
    if (message.ok) { call.resolve(message.result); return; }
    const { code = 'CORE_FAILURE', prerequisites = [], problem, reason, cause } = message.error ?? {};
    recordFailure(call.channel, call.startedAt, code);
    call.reject(ipcError(code, prerequisites, problem, reason, cause));
  }

  function exited(/** @type {any} */ child) {
    if (core !== child) return;
    core = null;
    onExit();
    for (const call of pending.values()) { clearTimeout(call.timer); call.reject(ipcError('CORE_EXITED')); }
    pending.clear();
    if (leaving) return;
    emit({ event: 'core.exited' });
    const now = Date.now();
    while (restarts.length && now - restarts[0] >= RESTART_WINDOW_MS) restarts.shift();
    if (restarts.length < RESTARTS) { restarts.push(now); start(true); } else emit({ event: 'core.stopped' });
  }

  function start(restarted = false) {
    const child = fork();
    core = child;
    if (restarted) child.once('spawn', () => emit({ event: 'core.restarted' }));
    child.on('error', () => {}); // Electron emits exit after a fatal V8 error.
    child.on('exit', () => exited(child));
    child.on('message', (/** @type {any} */ message) => {
      // A request of the core has its own ids, which may repeat ours: only what names no channel is an answer.
      if (message.channel === undefined && pending.has(message.id)) settle(message); else onMessage(message, child);
    });
  }

  return {
    start: () => start(),
    current: () => core,
    leaving: () => leaving,
    /** Says something to `child` only while it is still the core in service. */
    tell: (/** @type {any} */ child, /** @type {object} */ message) => { if (child && core === child) child.postMessage(message); },
    /** @param {string} channel @param {any} payload @returns {Promise<any>} */
    request(channel, payload) {
      if (!core || leaving) return Promise.reject(ipcError('CORE_EXITED'));
      return new Promise((resolve, reject) => {
        const id = ++nextId, startedAt = Date.now();
        const timer = setTimeout(() => { pending.delete(id); recordFailure(channel, startedAt, 'CORE_TIMEOUT'); reject(ipcError('CORE_TIMEOUT')); }, timeouts[channel] ?? DEFAULT_TIMEOUT_MS);
        pending.set(id, { resolve, reject, timer, channel, startedAt });
        try { core.postMessage({ id, channel, payload }); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
      });
    },
    /** Asks it to stop every session and waits, within a limit. `null` when there is nothing to wait for. @returns {Promise<void> | null} */
    shutdown() {
      leaving = true;
      if (!core) return null;
      return new Promise(resolve => {
        const id = ++nextId;
        const done = () => { clearTimeout(timer); pending.delete(id); resolve(); };
        const timer = setTimeout(done, SHUTDOWN_MS);
        pending.set(id, { resolve: done, reject: done, timer, channel: 'core.shutdown', startedAt: Date.now() });
        core.postMessage({ id, channel: 'core.shutdown', payload: {} });
      });
    },
  };
}
