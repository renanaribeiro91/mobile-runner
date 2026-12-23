import { useCallback, useEffect, useState } from 'react';
import { invoke, useRunner } from '../../runner';
import { explain } from '../../runner-error';
import type { KnownScreens } from './known-screens.types';

/** What the Runner knows of a project's screens, read again when the agent or this screen changes it. */
export function useKnownScreens(repositoryId: string) {
  const [known, setKnown] = useState<KnownScreens | null>(null);
  const [failure, setFailure] = useState('');
  const ask = useCallback(async (channel: string, payload: object) => {
    try { setKnown(await invoke(channel, { repositoryId, ...payload }) as KnownScreens); setFailure(''); return true; }
    catch (error) { setFailure(explain(error)); return false; }
  }, [repositoryId]);
  const load = useCallback(() => { void ask('screens.known', {}); }, [ask]);
  useEffect(load, [load]);
  useRunner('screens.changed', payload => { if ((payload as { repositoryId?: string } | undefined)?.repositoryId === repositoryId) load(); });
  return { known, failure, reload: load, change: (op: string, args: object) => ask('screens.change', { op, ...args }) };
}
