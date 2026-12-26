import { useCallback, useRef, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { useBackoffPoll } from '../../shared/polling/hooks/use-backoff-poll';
import { problemOf } from '../../workspace/tabs/model/tab-problem';
import type { TabProblem } from '../../workspace/tabs/types/tab-notice.types';
import { firstRun, withActions } from '../model/store-run';
import type { Snapshot } from '../types/store.types';

/** The app's actions as they happen. `run` grows when the app reloads and its counter starts over. */
export function useStoreActions(sessionId: string, live: boolean) {
  const [state, setState] = useState(firstRun);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const last = useRef(0);
  const read = useCallback(() => ask<Snapshot>('inspector.store', { sessionId, since: last.current }).then(snapshot => {
    const restarted = snapshot.last < last.current;
    // The next read starts from zero: what was kept belongs to the old run.
    last.current = restarted ? 0 : snapshot.actions.at(-1)?.n ?? last.current;
    setState(current => withActions(current, snapshot, restarted)); setProblem(null);
  }, failure => { setProblem(problemOf(failure)); throw failure; }), [sessionId]);
  return { ...state, last, problem, readNow: useBackoffPoll(read, live) };
}
