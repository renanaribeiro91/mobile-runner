// @ts-check
import os from 'node:os';
import { hostKey } from './device-host.mjs';

/**
 * Watches the network while a session runs: `onLost` once when no address the device can reach exists any more, and `onChange(next)` when a different one
 * has held for `stableTicks` checks in a row (or the same one returns after a loss) and is confirmed once more right before acting. A failed `onChange` is tried
 * again for as long as the session runs, waiting longer after each failure in a row (up to `maxRetryMs`), or at once when the interfaces change. Inconclusive readings and ticks while `isBusy()` are skipped: neither is evidence about the network.
 * While the interfaces are the same and the last check was steady, the probes run only every `recheckMs` (a VPN can connect or disconnect without an interface changing: 15 s is how long such a change waits at most).
 */
export function watchDeviceHost({ choose, current, onChange, onLost = () => {}, isBusy = () => false, pollMs = 5000, stableTicks = 2, interfaces = os.networkInterfaces, recheckMs = 15000, maxRetryMs = 300000, now = Date.now }) {
  let deployed = hostKey(current), pending = null, count = 0, lost = false, stopped = false, timer, fingerprint, checkedAt = 0, failures = 0, retryAt = 0;
  const tick = async () => {
    const seen = JSON.stringify(interfaces());
    const steady = !pending && !lost && seen === fingerprint && now() - checkedAt < recheckMs;
    if (seen !== fingerprint) retryAt = 0;
    const resting = now() < retryAt;
    const read = isBusy() || steady || resting ? null : await choose().catch(() => null);
    if (!steady && !resting && !isBusy()) { fingerprint = seen; checkedAt = read && !read.inconclusive ? now() : 0; }
    const next = read?.inconclusive ? null : read;
    if (stopped) return;
    if (next?.kind === 'none') { if (!lost) { lost = true; await onLost(); } }
    else if (next) {
      const key = hostKey(next);
      if (key === deployed && !lost) { pending = null; count = 0; }
      else {
        count = key === pending ? count + 1 : 1; pending = key;
        if (count >= stableTicks) {
          const again = await choose().catch(() => null);
          if (stopped) return;
          if (again?.inconclusive || !again || hostKey(again) !== key || isBusy()) { pending = null; count = 0; }
          else {
            const wasLost = lost; deployed = key; pending = null; count = 0; lost = false;
            // `false` says the app did not reach the new address: it counts as lost, so the same address is tried again.
            if (await Promise.resolve(onChange(next, { wasLost })).catch(() => false) !== false) failures = 0;
            else { lost = true; retryAt = now() + Math.min(pollMs * 2 ** failures++, maxRetryMs); }
          }
        }
      }
    }
    if (!stopped) timer = setTimeout(() => void tick().catch(() => {}), pollMs).unref();
  };
  timer = setTimeout(() => void tick().catch(() => {}), pollMs).unref();
  return () => { stopped = true; clearTimeout(timer); };
}
