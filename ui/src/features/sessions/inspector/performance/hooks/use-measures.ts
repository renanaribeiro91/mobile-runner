import { useCallback, useState } from 'react';
import { ask } from '../../../../../shared/runner/model/runner';
import { useBackoffPoll } from '../../../shared/polling/hooks/use-backoff-poll';
import { problemOf } from '../../../workspace/tabs/model/tab-problem';
import type { TabProblem } from '../../../workspace/tabs/types/tab-notice.types';
import { HISTORY } from '../constants/performance-panel.constants.ts';
import type { Measures, Metrics } from '../types/performance-panel.types';

/** The page's measures while the tab is in front, with the recent curve of its memory. `collect` measures again after the garbage goes. */
export function useMeasures(sessionId: string, live: boolean) {
  const [{ now, curve }, setMeasures] = useState<Measures>({ now: null, curve: [] });
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const read = useCallback((gc = false) => ask<Metrics>('inspector.performance', { sessionId, ...(gc ? { gc: true } : {}) }).then(found => {
    setMeasures(current => ({ now: found, curve: found.heapUsedBytes === undefined ? current.curve : [...current.curve, found.heapUsedBytes].slice(-HISTORY) }));
    setProblem(null);
  }, failure => { setProblem(problemOf(failure)); throw failure; }), [sessionId]);
  const readNow = useBackoffPoll(() => read(), live);
  return { now, curve, problem, readNow, collect: () => { void read(true).catch(() => {}); } };
}
