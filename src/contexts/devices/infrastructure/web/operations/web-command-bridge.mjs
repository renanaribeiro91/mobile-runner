// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { PASSED_CODES } from './web-command-bridge.constants.mjs';

export function createWebCommandBridge(port, { timeoutMs = 30000 } = {}) {
  /** @type {Map<string, { resolve: (value: any) => void, reject: (error: Error) => void, timer: ReturnType<typeof setTimeout> }>} */
  const pending = new Map();
  /** @type {Map<string, Set<(method: string, params: any) => void>>} */
  const listeners = new Map();
  return {
    /** @param {any} message */
    receive(message) {
      if (message?.channel === 'web.event' && typeof message.payload?.sessionId === 'string') {
        for (const handler of [...(listeners.get(message.payload.sessionId) ?? [])]) { try { handler(message.payload.method, message.payload.params); } catch { /* one listener failing must not starve the others */ } }
        return true;
      }
      if (message?.channel !== 'web.result' || typeof message.id !== 'string') return false;
      const call = pending.get(message.id);
      if (!call) return true;
      pending.delete(message.id); clearTimeout(call.timer);
      if (message.ok) call.resolve(message.value);
      else call.reject(new RunnerError(PASSED_CODES.has(message.error?.code) ? message.error.code : 'WEB_COMMAND_FAILED', { reason: message.error?.message }));
      return true;
    },
    /** The page's protocol events, forwarded by main only while someone listens (the inspector). @param {string} sessionId @param {(method: string, params: any) => void} handler */
    subscribe(sessionId, handler) {
      const set = listeners.get(sessionId) ?? new Set();
      listeners.set(sessionId, set);
      if (!set.size) port.postMessage({ channel: 'web.inspect', payload: { sessionId, on: true } });
      set.add(handler);
      return () => {
        set.delete(handler);
        if (!set.size) { listeners.delete(sessionId); try { port.postMessage({ channel: 'web.inspect', payload: { sessionId, on: false } }); } catch { /* the core is going away */ } }
      };
    },
    /** `inspector` lets the DevTools frontend's own domains through, which the agent's closed list does not; `peek` reads the window only if it is already open, never opening one. @param {string} sessionId @param {string} method @param {object} [params] @param {boolean} [inspector] @param {boolean} [peek] */
    command(sessionId, method, params, inspector = false, peek = false) {
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        const timer = setTimeout(() => { pending.delete(id); reject(new RunnerError('CORE_TIMEOUT')); }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try { port.postMessage({ id, channel: 'web.command', payload: { sessionId, method, ...(params ? { params } : {}), ...(inspector ? { inspector } : {}), ...(peek ? { peek } : {}) } }); }
        catch (error) { clearTimeout(timer); pending.delete(id); reject(/** @type {Error} */ (error)); }
      });
    },
  };
}
