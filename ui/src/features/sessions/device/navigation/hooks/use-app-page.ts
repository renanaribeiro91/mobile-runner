import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, invoke, onRunner } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { SETTLE_MS } from '../constants/navigation-bar.constants.ts';
import type { Page } from '../types/navigation-bar.types';

/** The page the app is on, which follows the app, and the way to move it through its own history or to an address. */
export function useAppPage(sessionId: string) {
  const [page, setPage] = useState<Page | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef(0);
  const read = useCallback(() => {
    const mine = ++asked.current;
    return ask<Page>('session.page', { sessionId }).then(found => { if (mine === asked.current) setPage(found); }, () => {});
  }, [sessionId]);
  useEffect(() => {
    void read();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onRunner('session.page', payload => {
      if ((payload as { sessionId?: string } | undefined)?.sessionId !== sessionId) return;
      clearTimeout(timer); timer = setTimeout(() => void read(), SETTLE_MS);
    });
    return () => { stop(); clearTimeout(timer); };
  }, [sessionId, read]);
  /** @returns whether the app went */
  async function navigate(action: 'back' | 'forward' | 'reload' | 'go', url?: string) {
    setBusy(true); setProblem('');
    try { await invoke('session.navigate', { sessionId, action, ...(url ? { url } : {}) }); return true; }
    catch (failure) { setProblem(explain(failure)); return false; }
    finally { setBusy(false); void read(); }
  }
  return { page, busy, problem, setProblem, navigate };
}
