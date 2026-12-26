import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, onRunner } from '../../../../../shared/runner/model/runner';
import { reloadInstalls, useInstalls } from '../../../../installs/model/installs';
import { forgetEnvironment } from '../../../environment/panel/model/environment-memory';
import type { Session } from '../../../shared/state/types/session.types';
import { readSessions, unchanged } from '../model/session-reading';
import { forgetShare } from '../../../links/share/components/ShareSession';
import { useWindowVisible } from '../../../../../shared/window/hooks/use-window-visible';
import { nextSelection } from '../../history/model/session-selection';
import { usePollHealth } from '../../../shared/polling/hooks/use-poll-health';
import { useProjectNames } from './use-project-names';

let prefetched: Promise<unknown> | null = null;
/** Reads the session list once the app is idle, so opening Sessões does not wait on the core. */
export function prefetchSessions() { prefetched ??= invoke('session.list', {}).catch(() => null); }

/** The sessions and installs of the Runner, kept current, and which one is open. */
export function useSessionList({ active, open }: { active: boolean; open?: { id: string; request: number } }) {
  const visible = useWindowVisible();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const { stalled, failed, succeeded } = usePollHealth();
  const projects = useProjectNames();
  const { refresh: refreshCatalog, drop: dropCatalog } = projects;
  const mounted = useRef(false);
  const request = useRef(0);
  const known = useRef<Set<string> | null>(null);
  const installs = useInstalls();
  const installIds = useRef<Set<string>>(new Set());
  installIds.current = new Set(installs.operations.map(operation => operation.id));
  // Another screen asks for one item to be open (a session already in progress, or the install it just started): it stays selected until the lists reach it,
  // and neither the first load nor a list that does not have it yet moves the selection. Choosing another item ends the request.
  const requested = useRef('');
  useEffect(() => { if (open) { requested.current = open.id; setSelectedId(open.id); setShowAll(false); } }, [open]);
  const refresh = useCallback(async (source?: Promise<unknown>) => {
    const current = ++request.current;
    try {
      const result = await (source ?? invoke('session.list', {}));
      if (!mounted.current || current !== request.current) return;
      const items = readSessions(result);
      for (const id of known.current ?? []) if (!items.some(item => item.id === id)) { forgetEnvironment(id); forgetShare(id); }
      setSessions(prior => unchanged(prior, items) ? prior : items);
      const before = known.current;
      known.current = new Set(items.map(item => item.id));
      const wanted = requested.current;
      if (wanted && (items.some(item => item.id === wanted) || installIds.current.has(wanted))) requested.current = '';
      setSelectedId(selected => nextSelection({ items, known: before, wanted, installIds: installIds.current, selected }));
      succeeded();
    } catch {
      if (mounted.current && current === request.current) failed(!known.current);
    } finally {
      if (mounted.current && current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; ++request.current; dropCatalog(); };
  }, [dropCatalog]);

  useEffect(() => {
    if (!active || !visible) return;
    // The list read at startup shows at once; the live read right after keeps it true.
    const warm = prefetched; prefetched = null;
    void (warm ? warm.then(found => found ? refresh(Promise.resolve(found)) : undefined).then(() => refresh()) : refresh());
    void refreshCatalog();
    // The events below keep the list current; this slow clock only covers one that never arrived, and rests while the window is hidden.
    const timer = setInterval(() => { if (!document.hidden) { void refresh(); void reloadInstalls(); } }, 30000);
    // A burst of session events (a build logging) reads the list once, not once per event.
    let pending: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = onRunner(['session.changed', 'catalog.changed'], (_payload, event) => {
      if (event === 'catalog.changed') void refreshCatalog();
      else pending ??= setTimeout(() => { pending = undefined; void refresh(); }, 1000);
    });
    return () => { ++request.current; dropCatalog(); clearInterval(timer); clearTimeout(pending); unsubscribe(); };
  }, [active, visible, refresh, refreshCatalog, dropCatalog]);

  const pick = useCallback((id: string) => { requested.current = ''; setSelectedId(id); setShowAll(false); }, []);
  return { sessions, installs, projects, loading, stalled, selectedId, pick, showAll, setShowAll, watching: active && visible, refresh,
    isInstall: (id: string) => installIds.current.has(id),
    retry: () => { void refresh(); void refreshCatalog(); void reloadInstalls(); } };
}
export type SessionList = ReturnType<typeof useSessionList>;
