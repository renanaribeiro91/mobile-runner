import { useCallback, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowDownToLine, FileDown } from 'lucide-react';
import { SavedNotice } from '../../../../shared/components/saved-file';
import { Skeleton } from '../../../../shared/components/skeleton';
import { LogEventDetail } from './LogEventDetail';
import { LogFilterBar } from './LogFilterBar';
import { LogItem } from './LogLine';
import { LogTableHead } from './LogTableHead';
import { shortChannelLabels } from '../model/log-labels.constants';
import { buildItems, deriveSteps, groupLines, isTiming, type Item, type Line, type LogEvent } from '../model/log-model';
import { READ_LIMIT } from '../model/log-reading';
import { byArrival, sortedItems, type Sort } from '../model/log-sort';
import { terminalStates } from '../../shared/model/status';
import { useLogExport } from '../hooks/use-log-export';
import { useLogFilters } from '../hooks/use-log-filters';
import { useLogRows } from '../hooks/use-log-rows';
import { useLogScroll } from '../hooks/use-log-scroll';
import { pollStalledText } from '../../shared/hooks/use-poll-health';

type Props = {
  sessionId: string; label?: string; active: boolean; state?: string; fileName?: string; errorsRequest?: boolean; onErrorsShown?: () => void;
  /** False while another tab is in front: nothing is read and no row is rendered, and coming back reads only what is new. */
  visible?: boolean;
  /** Opens the saved file: what support needs to place the logs (project, version, session), so the file stands on its own. */
  about?: [string, string][];
  /** The lines of something that keeps its own log (an install): shown as they come, with nothing to read from the core. */
  entries?: LogEvent[];
};

export function SessionLogs({ sessionId, label, active, visible = true, state, errorsRequest = false, onErrorsShown, about = [], entries, fileName = 'logs' }: Props) {
  const scrollHintId = useId();
  const reading = useRef(() => false);
  // A session that ended gets one last read (what it wrote while stopping) and no more polling.
  const { rows, newCount, loading, complete, stalled, showNotice, clearNew, showLatest } = useLogRows({ sessionId, active, visible, ended: terminalStates.has(state ?? ''), entries, reading });
  const events = useMemo(() => rows.filter(log => !isTiming(log)), [rows]);
  const filters = useLogFilters({ events, sessionId, errorsRequest, onErrorsShown });
  const { needle, passes, openAll } = filters;
  const [sort, setSort] = useState<Sort>({ key: 'time', dir: 'asc' });
  // The event shown in the side panel: kept as it was when picked, so more lines arriving never change it.
  const [selected, setSelected] = useState<Line | null>(null);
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
  const pick = useCallback((line: Line) => setSelected(current => current?.key === line.key ? null : line), []);
  function moveSelection(delta: number) {
    const lineItems = items.filter((item): item is Extract<Item, { kind: 'line' }> => item.kind === 'line');
    const at = lineItems.findIndex(item => item.key === selected?.key);
    const next = lineItems[at + delta];
    if (!next) return;
    setSelected(next.line);
    scroll.virtualizer.scrollToIndex(items.indexOf(next), { align: 'auto' });
  }
  function keyboard(event: KeyboardEvent) {
    if (!selected) return;
    if (event.key === 'Escape') { event.preventDefault(); setSelected(null); return; }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !(event.target as HTMLElement).closest('input, textarea, select, [role="separator"]')) { event.preventDefault(); moveSelection(event.key === 'ArrowDown' ? 1 : -1); }
  }
  const originWidth = Math.max(4, ...filters.origins.map(value => shortChannelLabels[value]?.length ?? 0));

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
    <div ref={scroll.table} className="log-table" data-net={net} style={{ '--log-origin': `calc(${originWidth}ch + 14px + var(--space-1) + var(--space-1))` } as CSSProperties}>
      {filters.present.levels.size > 0 && <LogTableHead net={net} sort={sort} onSort={setSort} />}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado. */}
      <div ref={scroll.parent} role="log" aria-live="off" aria-label="Logs da sessão" aria-describedby={scrollHintId} tabIndex={0} data-testid="log-view" className="log-view" {...scroll.view}>
        {!items.length && !loading && !stalled && <p className="log-empty">{needle ? 'Nenhum log contém esse texto.' : filters.filtered ? 'Nenhum log para estes filtros.' : 'Ainda não há logs. Eles aparecem aqui assim que a sessão começa a rodar.'}</p>}
        <div style={{ height: scroll.totalSize, position: 'relative' }}>
          {(visible ? scroll.virtualizer.getVirtualItems() : []).map(row => {
            const item = items[row.index];
            return <div key={row.key} data-index={row.index} ref={scroll.virtualizer.measureElement} className="log-row"
              style={{ transform: `translateY(${row.start}px)` }}>
              <LogItem item={item} needle={needle} net={net} locked={filters.openAll} picked={item.kind === 'line' && selected?.key === item.line.key} onOpen={open} onPick={pick} />
            </div>;
          })}
        </div>
      </div>
    </div>
    </div>
    {selected && <LogEventDetail members={selected.members} sessionId={sessionId} needle={needle} net={net} onClose={() => setSelected(null)} onFacet={filters.addFacet} onFail={() => setNotice('Não foi possível copiar.')} />}
    </div>
  </section>;
}
