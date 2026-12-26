// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { createPendingCalls } from '../../../../../shared/process/calls/pending-calls.mjs';
import { PASSED_CODES } from './web-command-bridge.constants.mjs';

export function createWebCommandBridge(port, { timeoutMs = 30000 } = {}) {
  const calls = createPendingCalls(port, { timeoutMs });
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
      calls.settle(message, error => new RunnerError(PASSED_CODES.has(error?.code) ? error.code : 'WEB_COMMAND_FAILED', { reason: error?.message }));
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
      return calls.ask('web.command', { sessionId, method, ...(params ? { params } : {}), ...(inspector ? { inspector } : {}), ...(peek ? { peek } : {}) });
    },
  };
}
