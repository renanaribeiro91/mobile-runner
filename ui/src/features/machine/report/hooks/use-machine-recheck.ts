import { useEffect } from 'react';
import { NETWORK_RECHECK_MAX_MS, NETWORK_RECHECK_MIN_MS } from '../constants/use-machine-check.constants.ts';
import { isNetworkPending, owesReading } from '../model/machine-report';
import type { Prerequisite } from '../types/machine.types';

/** When this computer is worth another look, without being asked. */
export function useMachineRecheck({ prerequisites, shown, check }: { prerequisites: Prerequisite[]; shown: boolean; check: () => Promise<void> }) {
  // Network states change outside the app (VPN, proxy, Wi-Fi): while one is pending, look again when the window returns or the network comes back,
  // and on a clock that waits longer each time nothing changed (20 s, up to 2 min) and stops while the window is hidden (it resumes when the window shows again), so a fixed one clears itself without a check running all day.
  // The reading starts tools on the machine, so it never runs more often than this.
  const networkPending = prerequisites.some(isNetworkPending);
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => {
    if (!networkPending) return;
    let delay = NETWORK_RECHECK_MIN_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => { timer = setTimeout(() => { if (document.hidden) return; void check(); delay = Math.min(delay * 2, NETWORK_RECHECK_MAX_MS); wait(); }, delay); };
    const back = () => { if (document.hidden) return; clearTimeout(timer); delay = NETWORK_RECHECK_MIN_MS; void check(); wait(); };
    wait();
    window.addEventListener('focus', back);
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(timer); window.removeEventListener('focus', back); window.removeEventListener('online', back); document.removeEventListener('visibilitychange', back); };
  }, [networkPending]);
  // Ajustes shows what the machine is now: look on entering the screen and, while something is pending, again when the window regains focus or the network comes back.
  // With everything ready nothing runs on its own: the reading starts tools on the machine.
  const pending = owesReading(prerequisites);
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => { if (shown) void check(); }, [shown]);
// biome-ignore lint/correctness/useExhaustiveDependencies: check usa refs para não sobrepor verificações.
  useEffect(() => {
    if (!shown || !pending) return;
    const back = () => { void check(); };
    window.addEventListener('focus', back);
    window.addEventListener('online', back);
    return () => { window.removeEventListener('focus', back); window.removeEventListener('online', back); };
  }, [shown, pending]);
}
