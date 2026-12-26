import { useCallback, useEffect, useRef, useState } from 'react';
import { isRunning } from '../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import { invoke, onRunner } from '../../../../shared/runner/model/runner';
import type { BrokenRepository, Repository } from '../types/repository.types';
import type { RunningSession } from '../types/use-repositories.types';

/** The registered projects and which of them have a session open: read again on opening, on coming back to the window and whenever the core says they changed. */
export function useRepositories(onFailure: (error: unknown) => void) {
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [broken, setBroken] = useState<BrokenRepository[]>([]);
  const [running, setRunning] = useState<Set<string>>(new Set());
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    const all = await invoke('catalog.list', {}) as (Repository | (BrokenRepository & { manifest?: undefined }))[];
    if (!alive.current) return;
    setRepositories(all.filter((item): item is Repository => !('problem' in item)));
    setBroken(all.filter((item): item is BrokenRepository => 'problem' in item));
  }, []);
  const loadRunning = useCallback(() => {
    invoke('session.list', {}).then(result => {
      if (alive.current && Array.isArray(result)) setRunning(new Set((result as RunningSession[]).filter(item => isRunning(item) && item.repositoryId).map(item => item.repositoryId as string)));
    }, () => {});
  }, []);
  const failed = useRef(onFailure);
  failed.current = onFailure;
  useEffect(() => {
    alive.current = true;
    const reread = () => { void refresh().catch(() => {}); };
    const reload = () => { reread(); loadRunning(); };
    void refresh().catch(error => failed.current(error));
    window.addEventListener('focus', reload);
    const unsubscribe = onRunner(['project.changed', 'catalog.changed', 'session.changed'], (_payload, event) => { if (event === 'session.changed') loadRunning(); else reread(); });
    return () => { alive.current = false; window.removeEventListener('focus', reload); unsubscribe(); };
  }, [refresh, loadRunning]);
  return { repositories, broken, running, refresh, loadRunning };
}
