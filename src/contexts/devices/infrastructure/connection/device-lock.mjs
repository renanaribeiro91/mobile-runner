import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { iosDeviceFailure } from './device-failures.mjs';

/** An agent's action waits this long for the person to unlock; then the agent is told, and may ask again. */
export const AGENT_LOCK_WAIT_MS = 30000;

/** A locked device waits for the person to unlock it (told once) and goes on by itself; Stop ends the wait. Only a caller that cannot wait forever gives `limitMs`.
 * @param {() => Promise<boolean>} isLocked @param {{ signal?: AbortSignal, onLocked?: () => any, limitMs?: number, intervalMs?: number, sleep?: (ms: number) => Promise<any> }} options */
export async function waitWhileLocked(isLocked, { signal, onLocked, limitMs = Infinity, intervalMs = 2000, sleep = ms => delay(ms, undefined, { signal }) }) {
  if (!(await isLocked())) return;
  await onLocked?.();
  for (let waited = 0; waited < limitMs; waited += intervalMs) {
    await sleep(intervalMs);
    if (!(await isLocked())) return;
  }
  throw new RunnerError('DEVICE_LOCKED');
}

/** iOS only says it is locked by refusing: the same call is retried until the person unlocks or stops. */
export async function retryWhileLocked(call, fallback, { signal, onLocked, intervalMs = 3000 }) {
  for (;;) {
    try { return await call(); }
    catch (error) {
      const failure = error instanceof RunnerError ? error : iosDeviceFailure(error, fallback);
      if (failure.code !== 'IOS_DEVICE_LOCKED') throw failure;
      await onLocked?.();
      await delay(intervalMs, undefined, { signal });
    }
  }
}
