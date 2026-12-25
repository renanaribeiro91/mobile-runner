// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';

// Only the utility process can call this bridge; it is never exposed to renderer IPC.
export function createSecretBridge(port, { timeoutMs = 30000 } = {}) {
  const pending = new Map();
  function receive(message) {
    if (message?.channel !== 'secrets.result' || typeof message.id !== 'string') return false;
    const call = pending.get(message.id);
    if (!call) return true;
    pending.delete(message.id); clearTimeout(call.timer);
    if (message.ok) call.resolve(message.value);
    else call.reject(new RunnerError(message.error?.code === 'SECRET_STORAGE_UNAVAILABLE' ? message.error.code : 'CONFIG_INVALID'));
    return true;
  }
  function request(channel, payload) {
    return new Promise((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => { pending.delete(id); reject(new RunnerError('CORE_TIMEOUT')); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try { port.postMessage({ id, channel, payload }); }
      catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }
  return {
    get: (scope, key) => request('secrets.resolve', { scope, key }),
    set: (scope, key, value) => request('secrets.store', { scope, key, value }),
    receive,
  };
}
