import { useEffect, useState, type RefObject } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { problemOf } from '../../workspace/tabs/model/tab-problem';
import type { Snapshot, StoreAnswer } from '../types/store.types';

/** The state after the action chosen and what it changed, read once: an action already happened never changes. A choice made before the app started over is let go. */
export function useStoreDetail(sessionId: string, run: number, last: RefObject<number>) {
  const [picked, setPicked] = useState<{ run: number; n: number } | null>(null);
  const [answer, setAnswer] = useState<StoreAnswer | null>(null);
  const chosen = picked?.run === run ? picked.n : null;
  useEffect(() => {
    if (chosen === null || !picked) return;
    let current = true;
    ask<Snapshot>('inspector.store', { sessionId, state: chosen, ...(chosen > 1 ? { previous: chosen - 1 } : {}), since: last.current }).then(
      detail => { if (current) setAnswer({ of: picked, detail }); }, failure => { if (current) setAnswer({ of: picked, problem: problemOf(failure) }); });
    return () => { current = false; };
  }, [sessionId, chosen, picked, last]);
  const shown = answer?.of === picked ? answer : null;
  return { chosen, detail: shown?.detail, detailProblem: shown?.problem,
    choose: (n: number) => { if (n !== chosen) setPicked({ run, n }); },
    retryDetail: () => setPicked(current => current && { ...current }) };
}
