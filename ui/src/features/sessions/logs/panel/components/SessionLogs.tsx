import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, FileDown } from 'lucide-react';
import { SavedNotice } from '../../../../../shared/saved-file/components/SavedNotice';
import { Skeleton } from '../../../../../shared/feedback/components/Skeleton';
import { LogEventDetail } from '../../detail/event/components/LogEventDetail';
import { LogFilterBar } from '../../filters/components/LogFilterBar';
import { LogTable } from '../../table/list/components/LogTable';
import { buildItems, deriveSteps, groupLines, isTiming } from '../../reading/model/log-model';
import { READ_LIMIT } from '../../reading/constants/log-reading.constants.ts';
import { byArrival, sortedItems } from '../../table/sort/model/log-sort';
import type { Sort } from '../../table/sort/types/log-sort.types';
import { terminalStates } from '../../../shared/state/model/status';
import { useLogExport } from '../../export/hooks/use-log-export';
import { useLogFilters } from '../../filters/hooks/use-log-filters';
import { useLogRows } from '../../reading/hooks/use-log-rows';
import { useLogScroll } from '../../table/list/hooks/use-log-scroll';
import { useLogSelection } from '../../table/list/hooks/use-log-selection';
import { pollStalledText } from '../../../shared/polling/constants/use-poll-health.constants.ts';
import type { Props } from '../types/session-logs.types';

export function SessionLogs({ sessionId, label, active, visible = true, state, errorsRequest = false, onErrorsShown, about = [], entries, fileName = 'logs' }: Props) {
  const scrollHintId = useId();
  const reading = useRef(() => false);
  // A session that ended gets one last read (what it wrote while stopping) and no more polling.
  const { rows, newCount, loading, complete, stalled, showNotice, clearNew, showLatest } = useLogRows({ sessionId, active, visible, ended: terminalStates.has(state ?? ''), entries, reading });
  const events = useMemo(() => rows.filter(log => !isTiming(log)), [rows]);
  const filters = useLogFilters({ events, sessionId, errorsRequest, onErrorsShown });
  const { needle, passes, openAll } = filters;
  const [sort, setSort] = useState<Sort>({ key: 'time', dir: 'asc' });
  const [opened, setOpened] = useState<Map<string, boolean>>(new Map());
  const { steps, stepOf } = useMemo(() => deriveSteps(rows, state), [rows, state]);
  const lines = useMemo(() => groupLines(events, stepOf), [events, stepOf]);
  // The network columns are there while the list shows requests; sorting by duration keeps them, as their header is what undoes it.
  const net = sort.key === 'duration' || (filters.counts.origins.http > 0 && (!filters.originSel.size || filters.originSel.has('http')));
  const sorted = !byArrival(sort);
  const items = useMemo(() => sorted ? sortedItems(lines.filter(line => passes(line.members[0])), sort) : buildItems(lines, steps, passes, openAll, opened), [sorted, sort, lines, steps, passes, openAll, opened]);
  const scroll = useLogScroll({ items, visible, complete, sorted, sort, reading, clearNew, showLatest });
  const { notice, setNotice, saved, saving, exportLogs } = useLogExport({ sessionId, fileName, title: label || fileName, about, rows, events, entries, filter: filters.filter });

  const open = useCallback((key: string, value: boolean) => setOpened(current => new Map(current).set(key, value)), []);
  const { selected, pick, keyboard, close } = useLogSelection(items, index => scroll.virtualizer.scrollToIndex(index, { align: 'auto' }));
  const empty = items.length || loading || stalled ? '' : needle ? 'Nenhum log contém esse texto.' : filters.filtered ? 'Nenhum log para estes filtros.' : 'Ainda não há logs. Eles aparecem aqui assim que a sessão começa a rodar.';
  return <section aria-labelledby="logs-title" className="logs-panel" onKeyDown={keyboard}>
    <h2 id="logs-title" className="sr-only">{label ? `Logs de ${label}` : 'Logs da sessão'}</h2>
    <div className="logs-bar">
      <input type="search" aria-label="Buscar nos logs" placeholder="Buscar nos logs" value={filters.search} onChange={event => filters.setSearch(event.target.value)} />
      {(!scroll.follow || newCount > 0) && !sorted && <button type="button" className="link" data-testid="log-follow" onClick={scroll.goToEnd}><ArrowDownToLine size={16} aria-hidden="true" />{newCount > 0 ? `${newCount} ${newCount === 1 ? 'nova linha' : 'novas linhas'}` : 'Ir para o fim'}</button>}
      <button type="button" className="logs-save" onClick={() => { void exportLogs(); }} disabled={saving || !rows.some(filters.passes)}><FileDown size={16} aria-hidden="true" />Salvar logs</button>
    </div>
    <LogFilterBar filters={filters} events={events} />
    {filters.filtered && rows.length >= READ_LIMIT && <p className="hint log-limit">A busca e os filtros valem para as últimas {rows.length.toLocaleString('pt-BR')} linhas.</p>}
    {loading && <Skeleton label="Carregando logs…" rows={4} />}
    {showNotice && <p role="status" className="notice" data-tone="warn">{pollStalledText}</p>}
    <p aria-live="polite" className="hint log-notice">{notice}</p>
    {saved && <SavedNotice saved={saved} />}
    <p id={scrollHintId} className="sr-only">Use as setas ou Page Down para rolar os logs.</p>
    <div className="logs-body" data-detail={selected ? 'open' : undefined}>
    <div className="log-list">
    <LogTable items={items} scroll={scroll} filters={filters} net={net} sort={sort} onSort={setSort} visible={visible} empty={empty} hintId={scrollHintId} picked={selected?.key} onOpen={open} onPick={pick} />
    </div>
    {selected && <LogEventDetail members={selected.members} sessionId={sessionId} needle={needle} net={net} onClose={close} onFacet={filters.addFacet} onFail={() => setNotice('Não foi possível copiar.')} />}
    </div>
  </section>;
}
