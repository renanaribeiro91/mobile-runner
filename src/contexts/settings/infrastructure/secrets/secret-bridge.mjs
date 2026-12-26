// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { createPendingCalls } from '../../../../shared/process/calls/pending-calls.mjs';

/** Only the utility process can call this bridge; it is never exposed to renderer IPC. @param {{ postMessage: (message: object) => void }} port @param {{ timeoutMs?: number }} [options] */
export function createSecretBridge(port, options) {
  const calls = createPendingCalls(port, options);
  return {
    get: (/** @type {string} */ scope, /** @type {string} */ key) => calls.ask('secrets.resolve', { scope, key }),
    set: (/** @type {string} */ scope, /** @type {string} */ key, /** @type {string} */ value) => calls.ask('secrets.store', { scope, key, value }),
    receive(/** @type {any} */ message) {
      if (message?.channel !== 'secrets.result' || typeof message.id !== 'string') return false;
      calls.settle(message, error => new RunnerError(error?.code === 'SECRET_STORAGE_UNAVAILABLE' ? error.code : 'CONFIG_INVALID'));
      return true;
    },
  };
}
