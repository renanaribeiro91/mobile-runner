// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../../domain/errors/errors.mjs';

/** Requests sent to another process, each waiting for the answer with its id, for `timeoutMs` at most. @param {{ postMessage: (message: object) => void }} port */
export function createPendingCalls(port, { timeoutMs = 30000 } = {}) {
  /** @type {Map<string, { resolve: (value: any) => void, reject: (error: unknown) => void, timer: ReturnType<typeof setTimeout> }>} */
  const pending = new Map();
  return {
    /** @param {string} channel @param {object} payload @returns {Promise<any>} */
    ask: (channel, payload) => new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => { pending.delete(id); reject(new RunnerError('CORE_TIMEOUT')); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try { port.postMessage({ id, channel, payload }); }
      catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    }),
    /** Hands an answer to who asked; one that nobody waits for any more is ignored. @param {any} message @param {(error: any) => Error} failure */
    settle(message, failure) {
      const call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id); clearTimeout(call.timer);
      if (message.ok) call.resolve(message.value); else call.reject(failure(message.error));
    },
  };
}
