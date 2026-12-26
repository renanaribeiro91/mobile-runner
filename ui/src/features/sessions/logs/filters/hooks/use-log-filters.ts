import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { shortChannelLabels } from '../../reading/constants/log-labels.constants';
import { channels, chipCounts, levelOf, levels, passesFilter } from '../../reading/model/log-model';
import type { Facet, LogEvent } from '../../reading/types/log-model.types';

const NONE: ReadonlySet<string> = new Set();
const toggled = (set: ReadonlySet<string>, value: string) => { const next = new Set(set); if (!next.delete(value)) next.add(value); return next; };

/** What the person asked to see of the lines read: search, level, origin and details, with how many lines each one would show. */
export function useLogFilters({ events, sessionId, errorsRequest, onErrorsShown }: { events: LogEvent[]; sessionId: string; errorsRequest: boolean; onErrorsShown?: () => void }) {
  const [levelSel, setLevelSel] = useState(NONE);
  const [originSel, setOriginSel] = useState(NONE);
  const [facets, setFacets] = useState<Facet[]>([]);
  const [search, setSearch] = useState('');
  const needle = useDeferredValue(search).trim().toLowerCase();
  // A level or origin that appeared in the session keeps its filter: lines leaving the newest-1000 window must not make it blink out and back.
  const seen = useRef({ sessionId: '', levels: new Set<string>(), origins: new Set<string>() });
  const present = useMemo(() => {
    if (seen.current.sessionId !== sessionId) seen.current = { sessionId, levels: new Set(), origins: new Set() };
    for (const log of events) { seen.current.levels.add(levelOf(log)); seen.current.origins.add(log.channel); }
    return { levels: new Set(seen.current.levels), origins: new Set(seen.current.origins) };
  }, [events, sessionId]);
  const origins = useMemo(() => channels.filter(value => present.origins.has(value)), [present]);
  const filter = useMemo(() => ({ levels: levelSel, origins: originSel, needle, facets }), [levelSel, originSel, needle, facets]);
  const passes = useCallback((log: LogEvent) => passesFilter(log, filter), [filter]);
  const counts = useMemo(() => chipCounts(events, filter), [events, filter]);
  const shown = useMemo(() => events.filter(passes).length, [events, passes]);
  const summary = ['Logs', [...originSel].map(id => shortChannelLabels[id]).join(', '), levels.filter(([id]) => levelSel.has(id)).map(([, text]) => text).join(', '), needle && `“${search.trim()}”`].filter(Boolean).join(' · ') + ` — ${shown.toLocaleString('pt-BR')} ${shown === 1 ? 'linha' : 'linhas'}`;

  useEffect(() => { if (errorsRequest) { setLevelSel(new Set(['error'])); setOriginSel(new Set()); onErrorsShown?.(); } }, [errorsRequest, onErrorsShown]);

  return {
    search, setSearch, needle, levelSel, originSel, facets, present, origins, counts, filter, passes, summary,
    filtered: levelSel.size > 0 || originSel.size > 0 || facets.length > 0 || search.trim() !== '',
    // A search, a level or a detail filter may match a line inside a closed group, so they open every group; an origin never splits a group from its lines.
    openAll: levelSel.size > 0 || facets.length > 0 || search.trim() !== '',
    toggleLevel: (id: string) => setLevelSel(current => toggled(current, id)),
    toggleOrigin: (id: string) => setOriginSel(current => toggled(current, id)),
    clear: () => { setLevelSel(NONE); setOriginSel(NONE); setFacets([]); setSearch(''); },
    addFacet: useCallback((facet: Facet) => setFacets(current => [...current.filter(item => !(item.key === facet.key && item.value === facet.value)), facet]), []),
    removeFacet: (facet: Facet) => setFacets(current => current.filter(item => item !== facet)),
  };
}
export type LogFilters = ReturnType<typeof useLogFilters>;
