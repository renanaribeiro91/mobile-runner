import { useCallback, useEffect, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import type { Prerequisite, ToolUpdate } from '../types/machine.types';

/** The new versions of what this computer has: looked up apart from the check, which never waits for the internet, and again when the check changes. Without an answer there is simply nothing to offer. */
export function useToolUpdates({ shown, prerequisites }: { shown: boolean; prerequisites: Prerequisite[] }) {
  const [updates, setUpdates] = useState<ToolUpdate[]>([]);
  const look = useCallback((fresh = false) => ask<{ updates?: ToolUpdate[] }>('doctor.updates', fresh ? { fresh } : {}).then(found => setUpdates(found.updates ?? []), () => {}), []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: uma verificação nova da máquina pede as versões de novo.
  useEffect(() => { if (shown) void look(); }, [shown, prerequisites, look]);
  return { updates, look };
}
