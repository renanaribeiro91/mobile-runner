import { useEffect, useState } from 'react';
import { invoke, onRunner } from '../../../shared/runner/model/runner';
import { explain } from '../../../shared/runner/model/runner-error';
import { BURST_MS, GROUP_IDS } from '../constants/usage.constants.ts';
import type { Result, Usage } from '../types/free-space.types';
import { measured, nothingMeasured } from '../model/usage';

/** What each group takes and what holds it, read again when a session changes and whenever asked. */
export function useSpaceUsage(active: boolean) {
  const [usage, setUsage] = useState<Usage>(nothingMeasured);
  const [reads, setReads] = useState(0);
  const measure = () => setReads(count => count + 1);
  const reading = active && reads > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` asks for the same measure again.
  useEffect(() => {
    if (!reading) return;
    let live = true;
    for (const id of GROUP_IDS) invoke('cache.estimate', { groups: [id] }).then(
      result => { if (live) setUsage(current => measured(current, id, result as Result)); },
      error => { if (live) setUsage(current => ({ ...current, groups: { ...current.groups, [id]: { failure: explain(error) } } })); });
    return () => { live = false; };
  }, [reading, reads]);
  // A session starting, stopping or removed changes what blocks the cleaning: measure again, once per burst of events.
  useEffect(() => {
    if (!reading) return;
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onRunner('session.*', () => { pending ??= setTimeout(() => { pending = undefined; measure(); }, BURST_MS); });
    return () => { clearTimeout(pending); unsubscribe(); };
  }, [reading]);
  return { usage, opened: reads > 0, measure };
}
