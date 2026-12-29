import { useCallback, useEffect, useRef, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import type { Prerequisite, ToolUpdate } from '../types/machine.types';

/** The new versions of what this computer has: looked up apart from the check, which never waits for the internet, and again when the check changes. Without an answer what was known stays. */
export function useToolUpdates({ shown, prerequisites }: { shown: boolean; prerequisites: Prerequisite[] }) {
  const [updates, setUpdates] = useState<ToolUpdate[]>([]);
  const asked = useRef(0);
  const look = useCallback(async (fresh = false) => {
    const mine = ++asked.current;
    const found = await ask<{ updates?: ToolUpdate[] }>('doctor.updates', fresh ? { fresh } : {}).catch(() => null);
    // The answer to an older look may still show what has just been updated.
    if (found && mine === asked.current) setUpdates(found.updates ?? []);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: uma verificação nova da máquina pede as versões de novo.
  useEffect(() => { if (shown) void look(); }, [shown, prerequisites, look]);
  return { updates, look };
}
