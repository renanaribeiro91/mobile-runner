import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { problemOf } from '../../workspace/tabs/components/TabNotice';
import type { TabProblem } from '../../workspace/tabs/types/tab-notice.types';
import { useBackoffPoll } from '../../shared/polling/hooks/use-backoff-poll';
import type { Entry, Snapshot } from '../types/store.types';
import { KEPT_ACTIONS } from '../constants/use-store.constants.ts';

/** The app's actions as they happen, and the state after the one chosen. */
export function useStore(sessionId: string, live: boolean) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState(0);
  const [info, setInfo] = useState<Snapshot | null>(null);
  const [problem, setProblem] = useState<TabProblem | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [detail, setDetail] = useState<Snapshot | null>(null);
  const [detailProblem, setDetailProblem] = useState<TabProblem | null>(null);
  const [detailTries, setDetailTries] = useState(0);

  const last = useRef(0);
  const read = useCallback(() => invoke('inspector.store', { sessionId, since: last.current }).then(value => {
    const snapshot = value as Snapshot;
    setInfo(snapshot); setProblem(null);
    // The app reloaded and its counter restarted: what was kept belongs to the old run, and the next read starts from zero.
    if (snapshot.last < last.current) { last.current = 0; setCursor(0); setEntries([]); setChosen(null); setDetail(null); setDetailProblem(null); return; }
    if (snapshot.actions.length) { last.current = snapshot.actions.at(-1)!.n; setCursor(last.current); setEntries(current => [...current, ...snapshot.actions].slice(-KEPT_ACTIONS)); }
  }, failure => { setProblem(problemOf(failure)); throw failure; }), [sessionId]);
  const readNow = useBackoffPoll(read, live);

  useEffect(() => {
    if (chosen === null) return;
    let current = true;
    invoke('inspector.store', { sessionId, state: chosen, ...(chosen > 1 ? { previous: chosen - 1 } : {}), since: cursor }).then(
      value => { if (current) { setDetail(value as Snapshot); setDetailProblem(null); } },
      failure => { if (current) setDetailProblem(problemOf(failure)); });
    return () => { current = false; };
  }, [sessionId, chosen, cursor, detailTries]);

  const choose = (n: number) => { if (n !== chosen) { setDetail(null); setDetailProblem(null); setChosen(n); } };
  const retryDetail = () => { setDetailProblem(null); setDetailTries(count => count + 1); };
  return { entries, info, problem, readNow, chosen, choose, detail, detailProblem, retryDetail };
}
