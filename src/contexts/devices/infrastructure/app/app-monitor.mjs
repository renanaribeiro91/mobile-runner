// @ts-check
import { setTimeout as delay } from 'node:timers/promises';

/**
 * Watches the app on its device while a session runs and tells only when what the device reports changes: 'OPEN', 'CLOSED' (the app is not running)
 * or 'DEVICE_LOST' (the device is not reachable). A reading that could not be taken (`undefined`) never changes anything, and a change counts only after
 * `confirmations` equal readings in a row, so a slow or busy device does not raise a false alarm. It closes nothing.
 * @param {{ probe: () => Promise<'OPEN' | 'CLOSED' | 'DEVICE_LOST' | undefined>, onChange: (status: 'OPEN' | 'CLOSED' | 'DEVICE_LOST') => unknown,
 *   active: () => boolean, intervalMs?: number, confirmations?: number, sleep?: typeof delay }} options
 */
export function monitorApp({ probe, onChange, active, intervalMs = 5000, confirmations = 2, sleep = delay }) {
  const stopper = new AbortController();
  let current = 'OPEN', candidate, seen = 0, pause = intervalMs;
  void (async () => {
    while (!stopper.signal.aborted) {
      await sleep(pause, undefined, { signal: stopper.signal, ref: false }).catch(() => {});
      if (stopper.signal.aborted || !active()) return;
      const status = await probe().catch(() => undefined);
      if (status === undefined || stopper.signal.aborted) continue;
      // Nothing tells when the app closes, so it is asked again: less often while nothing changes (up to 2 times `intervalMs`), at the base rate as soon as something differs.
      if (status === current) { candidate = undefined; pause = Math.min(Math.round(pause * 1.5), intervalMs * 2); continue; }
      pause = intervalMs;
      seen = status === candidate ? seen + 1 : 1;
      candidate = status;
      if (seen < confirmations) continue;
      current = status; candidate = undefined;
      await Promise.resolve(onChange(status)).catch(() => {});
    }
  })();
  return { stop() { stopper.abort(); } };
}
