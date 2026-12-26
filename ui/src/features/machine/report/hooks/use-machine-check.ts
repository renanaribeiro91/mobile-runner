import { useEffect, useRef, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { errorOf } from '../../../../shared/runner/model/runner-error';
import type { Prerequisite } from '../types/machine.types';
import { PREREQUISITES_KEY } from '../constants/use-machine-check.constants.ts';
import { useMachineRecheck } from './use-machine-recheck';
import { lastPrerequisites } from '../model/last-prerequisites';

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
      const report = await ask<{ prerequisites?: Prerequisite[] }>('doctor.run');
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
  useMachineRecheck({ prerequisites, shown, check });
  return { prerequisites, checking, failure, check };
}
export type MachineCheck = ReturnType<typeof useMachineCheck>;
