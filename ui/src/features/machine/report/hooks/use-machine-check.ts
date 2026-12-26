import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { errorOf } from '../../../../shared/runner/model/runner-error';
import type { Prerequisite } from '../types/machine.types';
import { isNetworkPending, owesReading } from '../model/machine-report';
import { PREREQUISITES_KEY, NETWORK_RECHECK_MIN_MS, NETWORK_RECHECK_MAX_MS } from '../constants/use-machine-check.constants.ts';

/** The last reading of the machine: the first screen shows it at once and the fresh check, run once the screen is idle, replaces it. */
const lastPrerequisites = (): Prerequisite[] => {
  try { const value = JSON.parse(localStorage.getItem(PREREQUISITES_KEY) ?? '[]'); return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.status === 'string' && typeof item.message === 'string') : []; } catch { return []; }
};
/** What this computer has ready. `shown` is Ajustes on screen. */
export function useMachineCheck(shown: boolean) {
  const [prerequisites, setPrerequisites] = useState<Prerequisite[]>(lastPrerequisites);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState('');
  const running = useRef(false), queued = useRef(false);
  async function check() {
    // A check asked for while one runs is not lost: it runs once right after.
    if (running.current) { queued.current = true; return; }
    running.current = true;
    setChecking(true);
    setFailure('');
    try {
      const report = await invoke('doctor.run', {}) as { prerequisites?: Prerequisite[] };
      setPrerequisites(report.prerequisites ?? []);
      try { localStorage.setItem(PREREQUISITES_KEY, JSON.stringify(report.prerequisites ?? [])); } catch { /* storage unavailable: the next open checks from nothing */ }
    } catch (error) { setFailure(errorOf(error).code); }
    finally { running.current = false; setChecking(false); if (queued.current) { queued.current = false; void check(); } }
  }
  // The machine is checked once the first screen is painted and idle, never before it: a missing tool shows up in the menu before the first session fails.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once when the app opens.
  useEffect(() => {
    const run = () => { void check(); };
    if ('requestIdleCallback' in window) { const id = window.requestIdleCallback(run, { timeout: 3000 }); return () => window.cancelIdleCallback(id); }
    const id = setTimeout(run, 1500);
    return () => clearTimeout(id);
  }, []);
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
  return { prerequisites, checking, failure, check };
}
export type MachineCheck = ReturnType<typeof useMachineCheck>;
