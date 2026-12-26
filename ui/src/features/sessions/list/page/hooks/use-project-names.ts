import { useCallback, useRef, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import type { StageMap } from '../../../../../shared/stages/types/stages.types';
import type { Entry } from '../types/use-project-names.types';

const isEntry = (item: unknown): item is Entry => Boolean(item) && typeof (item as Entry).id === 'string';

/** What each registered project is called and its environments, to name what the sessions point to. */
export function useProjectNames() {
  const [entries, setEntries] = useState<Record<string, { name: string; stages?: StageMap }>>({});
  const [state, setState] = useState<'loading' | 'empty' | 'ready' | 'error'>('loading');
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    setState('loading');
    try {
      const items = await invoke('catalog.list', {});
      if (!Array.isArray(items) || !items.every(isEntry)) throw new Error('Invalid catalog');
      if (current !== request.current) return;
      setEntries(Object.fromEntries(items.map(({ id, manifest }) => [id, { name: typeof manifest?.displayName === 'string' ? manifest.displayName.trim() : '', stages: manifest?.stages }])));
      setState(items.length ? 'ready' : 'empty');
    } catch { if (current === request.current) setState('error'); }
  }, []);
  /** An answer still on its way is no longer wanted. */
  const drop = useCallback(() => { ++request.current; }, []);
  const nameOf = useCallback((id?: string) => (id && entries[id]?.name) || 'Projeto', [entries]);
  return { state, refresh, drop, nameOf, stagesOf: (id?: string) => id ? entries[id]?.stages : undefined };
}
export type ProjectNames = ReturnType<typeof useProjectNames>;
