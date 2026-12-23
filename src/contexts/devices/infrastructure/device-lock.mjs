import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { iosDeviceFailure } from './device-failures.mjs';

const LOCK_WAIT_MS = 5 * 60000;

/** A locked device waits for the person to unlock it (told once); Stop ends the wait, and only the time limit fails. */
export async function waitWhileLocked(isLocked, { signal, onLocked, timeoutMs = LOCK_WAIT_MS, intervalMs = 2000 }) {
  if (!(await isLocked())) return;
  await onLocked?.();
  for (const end = Date.now() + timeoutMs; Date.now() < end;) {
    await delay(intervalMs, undefined, { signal });
    if (!(await isLocked())) return;
  }
  throw new RunnerError('ANDROID_DEVICE_LOCKED');
}

/** iOS only says it is locked by refusing: the same call is retried while the person unlocks. */
export async function retryWhileLocked(call, fallback, { signal, onLocked, timeoutMs = LOCK_WAIT_MS }) {
  for (const end = Date.now() + timeoutMs; ;) {
    try { return await call(); }
    catch (error) {
      const failure = error instanceof RunnerError ? error : iosDeviceFailure(error, fallback);
      if (failure.code !== 'IOS_DEVICE_LOCKED' || Date.now() > end) throw failure;
      await onLocked?.();
      await delay(3000, undefined, { signal });
    }
  }
}
