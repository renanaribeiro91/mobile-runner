import { type CSSProperties, Fragment, type ReactNode, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Skeleton } from '../skeleton';
import { Hint } from '../hint';
import { explain } from '../../runner-error';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowDownToLine, ArrowUp, Braces, FilterX, CircleX, Copy, EyeOff, FileDown, FileUp, Link, ListFilter, Loader, Terminal, X } from 'lucide-react';
import { pollStalledText, usePollHealth } from './use-poll-health';
import { terminalStates } from './status';
import { LevelMark, OriginIcon } from '../icons';
import { sessionReport } from '../../../../src/contexts/observation/domain/session-report.mjs';
import { RequestDetail, requestAsText, requestCopyText, responseCopyText, type Detail } from './RequestDetail';
import type { CopyAction } from './CopyActions';
import { Field, LogFlyout } from './LogFlyout';
import { curlCommand, curlWindows, fetchCode } from './curl';
import { hostIsWindows } from '../platform-labels';
import { watchLogs } from './watch-logs';
import { SavedNotice, saveFile, useSaved } from '../saved-file';
import { StackTrace, ValueTree, argsAsJson, detailAsText, textArgs } from './ValueTree';
import { type Facet, type Item, type Line, type LogEvent, type Step, buildItems, channels, chipCounts, bridgeLine, quietChannels, deriveSteps, facetLabels, facetValue, groupLines, httpParts, isTiming, levelOf, levels, occurrences, passesFilter, plain, preview, severities, seconds, statusTone, time } from './log-model';
import { bytesText } from '../bytes';

/** How many of the newest lines the first read asks for: what fits on screen, so the list appears before the whole window is read. */
const QUICK_READ = 100;
// While the person reads above the newest line nothing leaves the top under their eyes: the list keeps growing up to this, then trims when they follow again.
const READING_LIMIT = 10000;
// Following the newest line, the oldest leave in blocks, not one by one: the list changes shape rarely, out of sight at the top.
const FOLLOW_LIMIT = 5000;
const TRIM_BLOCK = 500;
const keepNewest = (logs: LogEvent[], reading: boolean) => reading ? logs.slice(-READING_LIMIT) : logs.length > FOLLOW_LIMIT + TRIM_BLOCK ? logs.slice(-FOLLOW_LIMIT) : logs;
const limit = 1000; // Limite máximo aceito pelo IPC; a lista é virtualizada, então o custo não cresce com ele.
const shortChannelLabels: Record<string, string> = { runner: 'Runner', build: 'Build', console: 'App', http: 'Rede', analytics: 'Analytics', android: 'Nativo', ios: 'Nativo', activity: 'Agente' };
const levelLabels: Record<string, string> = { trace: 'Detalhe', debug: 'Depuração', info: 'Info', warn: 'Aviso', error: 'Erro', fatal: 'Grave' };
const stepLabels: Record<Step['state'], string> = { running: 'em andamento', done: 'concluída', failed: 'falhou' };

function isLog(value: unknown, sessionId: string): value is LogEvent {
  if (!value || typeof value !== 'object') return false;
  const item = value as LogEvent;
  return item.sessionId === sessionId && typeof item.ts === 'string' &&
    channels.includes(item.channel) && severities.includes(item.severity) &&
    typeof item.message === 'string' && (item.id === undefined || typeof item.id === 'string') && (item.code === undefined || typeof item.code === 'string');
}

async function readLogs(query: object): Promise<LogEvent[]> {
  const result = await window.runner.invoke('logs.query', query);
  if (!Array.isArray(result) || !result.every((item: unknown) => isLog(item, (query as { sessionId: string }).sessionId))) throw new Error('Invalid logs');
  return result as LogEvent[];
}

function sameLog(a: LogEvent, b: LogEvent) {
  return a.ts === b.ts && a.message === b.message && a.channel === b.channel &&
    a.severity === b.severity && a.code === b.code && a.sessionId === b.sessionId;
}

function countNew(previous: LogEvent[] | null, next: LogEvent[]) {
  if (!previous?.length) return previous ? next.length : 0;
  const prefix = new Array<number>(next.length).fill(0);
  for (let i = 1, matched = 0; i < next.length; i++) {
    while (matched && !sameLog(next[i], next[matched])) matched = prefix[matched - 1];
    if (sameLog(next[i], next[matched])) matched++;
    prefix[i] = matched;
  }
  let matched = 0;
  for (const log of previous) {
    while (matched && (matched === next.length || !sameLog(log, next[matched]))) matched = prefix[matched - 1];
    if (matched < next.length && sameLog(log, next[matched])) matched++;
  }
  return next.length - matched;
}

function line(log: LogEvent) {
  const origin = detailAsText(log.detail);
  return `${time(log.ts)} [${log.channel}/${log.severity}] ${log.code ? `${log.code}: ` : ''}${plain(log.message)}${origin ? `\n${origin}` : ''}`;
}

const lineText = (log: LogEvent) => `${line(log)}${log.detail?.args ? `\n${argsAsJson(log.detail.args)}` : ''}`;

function Highlight({ text, needle }: { text: string; needle: string }) {
  if (!needle) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    parts.push(<Fragment key={at}>{text.slice(from, at)}<mark>{text.slice(at, at + needle.length)}</mark></Fragment>);
    from = at + needle.length;
  }
  return <>{parts}{text.slice(from)}</>;
}

const facetShown = ({ key, value }: Facet) => key === 'level' ? levelLabels[value] ?? value : key === 'origin' ? shortChannelLabels[value] ?? value : value;
const MAX_OCCURRENCES = 100;
/** Text selected inside the list: it is being read or copied, so the list stays as it is. */
const selectionInside = (view: HTMLElement | null) => { const selection = getSelection(); return Boolean(view && selection && !selection.isCollapsed && selection.anchorNode && view.contains(selection.anchorNode)); };
/** A drag that selected text in a line is for copying it: it does not open or close the line. */
const selectedText = () => (getSelection()?.toString() ?? '') !== '';

function LevelIcon({ severity }: { severity: string }) {
  const level = levels.find(([, , members]) => members.includes(severity))?.[0] ?? 'info';
  return <span className="log-level" data-level={level} role="img" aria-label={levelLabels[severity]} title={levelLabels[severity]}><LevelMark level={level} /></span>;
}

function Cells({ log, needle, net, count = log.count ?? 1 }: { log: LogEvent; needle: string; net: boolean; count?: number }) {
  const http = httpParts(log);
  const text = preview(log.message);
  const failed = log.channel === 'activity' && log.detail?.ok === false;
  return <>
    <time dateTime={log.ts}>{time(log.ts)}</time>
    <LevelIcon severity={log.severity} />
    <span className="log-origin"><OriginIcon origin={log.channel} />{shortChannelLabels[log.channel]}</span>
    {http ? <>
      <b className="log-method col-method">{http.method}</b>
      <span className="log-message"><span className="log-text"><Highlight text={http.path} needle={needle} /><span className="log-query"><Highlight text={http.query} needle={needle} /></span></span>{log.detail?.host && <span className="log-host">{log.detail.host}</span>}{log.detail?.viaServiceWorker && <span className="log-host">via service worker</span>}</span>
      <span className="log-num log-status" data-tone={statusTone(http.status)}>{http.status}</span>
      <span className="log-num col-ms">{http.ms}</span>
      <span className="log-num col-size">{log.detail?.size !== undefined && bytesText(log.detail.size)}</span>
    </> : <>
      {net && <span className="col-method" />}
      <span className={net ? 'log-message log-wide' : 'log-message'}><span className="log-text"><Highlight text={text.first} needle={needle} /></span>{text.more > 0 && <span className="log-more">+{text.more} {text.more === 1 ? 'linha' : 'linhas'}</span>}{log.detail?.serviceWorker && <span className="log-host">service worker</span>}
        {net && count > 1 && <span className="log-count">×{count}</span>}{net && failed && <span className="log-status" data-tone="fail">falhou</span>}</span>
      {!net && (count > 1 || failed) && <span className="log-meta">{count > 1 && <span className="log-count">×{count}</span>}{failed && <span className="log-status" data-tone="fail">falhou</span>}</span>}
    </>}
  </>;
}

function StepIcon({ state }: { state: Step['state'] }) {
  if (state === 'done') return <span className="log-level"><span className="sr-only">{stepLabels[state]}</span></span>;
  const Icon = state === 'failed' ? CircleX : Loader;
  return <span className="log-level" data-level={state === 'failed' ? 'error' : undefined} role="img" aria-label={stepLabels[state]}><Icon size={14} aria-hidden="true" /></span>;
}

type Sort = { key: 'time' | 'duration'; dir: 'asc' | 'desc' };
const durationOf = (line: Item & { kind: 'line' }) => Number(httpParts(line.line.members[0])?.ms ?? NaN);
/** The lines in the order asked for, flat (steps would hide lines): by time, or requests by duration with the ones without a duration last. */
function sortedItems(lines: Line[], { key, dir }: Sort): Item[] {
  const flat = lines.map(line => ({ kind: 'line' as const, key: line.key, line, nested: false, depth: 0 }));
  if (key === 'time') return dir === 'desc' ? flat.reverse() : flat;
  const sign = dir === 'desc' ? -1 : 1;
  return flat.sort((a, b) => { const x = durationOf(a), y = durationOf(b); return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : Number.isNaN(y) ? -1 : sign * (x - y); });
}
const nextSort = (current: Sort, key: Sort['key']): Sort => key === 'time' ? { key, dir: current.key === 'time' && current.dir === 'asc' ? 'desc' : 'asc' }
  : current.key === 'duration' ? (current.dir === 'desc' ? { key, dir: 'asc' } : { key: 'time', dir: 'asc' }) : { key, dir: 'desc' };

function SortHead({ id, label, sort, onSort, className }: { id: Sort['key']; label: string; sort: Sort; onSort: (next: Sort) => void; className?: string }) {
  const on = sort.key === id;
  const Arrow = sort.dir === 'desc' ? ArrowDown : ArrowUp;
  const state = on ? (sort.dir === 'asc' ? ', crescente' : ', decrescente') : '';
  return <span className={className}><button type="button" className="log-sort" aria-label={`Ordenar por ${label.toLowerCase()}${state}`} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => onSort(nextSort(sort, id))}>{label}{on && <Arrow size={12} aria-hidden="true" />}</button></span>;
}

/** `about` opens the saved file: what support needs to place the logs (project, version, session), so the file stands on its own. `entries` are the lines of something that keeps its own log (an install): they are shown as they come, with nothing to read from the core. */
export function SessionLogs({ sessionId, label, active: sessionActive, visible = true, state, errorsRequest = false, onErrorsShown, about = [], entries, fileName = 'logs' }: { fileName?: string; sessionId: string; label?: string; active: boolean; /** False while another tab is in front: nothing is read and no row is rendered, and coming back reads only what is new. */ visible?: boolean; state?: string; errorsRequest?: boolean; onErrorsShown?: () => void; about?: [string, string][]; entries?: LogEvent[] }) {
  const scrollHintId = useId();
  const [levelSel, setLevelSel] = useState<Set<string>>(new Set());
  const [originSel, setOriginSel] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<LogEvent[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const { stalled, failed, succeeded, showNotice } = usePollHealth();
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useSaved();
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState<Detail | null>(null);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(timer); }, [notice]);
  const [search, setSearch] = useState('');
  const [follow, setFollow] = useState(true);
  const [sort, setSort] = useState<Sort>({ key: 'time', dir: 'asc' });
  const [facets, setFacets] = useState<Facet[]>([]);
  // The event shown in the side panel: kept as it was when picked, so more lines arriving never change it.
  const [selected, setSelected] = useState<Line | null>(null);
  const [opened, setOpened] = useState<Map<string, boolean>>(new Map());
  const latest = useRef<LogEvent[] | null>(null);
  const loadedFor = useRef('');
  const savedTop = useRef(0);
  const followRef = useRef(true);
  // What the person is doing to the list decides whether it may change under their hand: lines that arrive meanwhile wait (and are counted) instead of moving the list.
  const touching = useRef({ pointer: false });
  const parent = useRef<HTMLDivElement>(null);
  const needle = useDeferredValue(search).trim().toLowerCase();
  const events = useMemo(() => rows.filter(log => !isTiming(log)), [rows]);
  // A level or origin that appeared in the session keeps its filter: lines leaving the newest-1000 window must not make it blink out and back.
  const seen = useRef({ sessionId: '', levels: new Set<string>(), origins: new Set<string>() });
  const present = useMemo(() => {
    if (seen.current.sessionId !== sessionId) seen.current = { sessionId, levels: new Set(), origins: new Set() };
    for (const log of events) { seen.current.levels.add(levelOf(log)); seen.current.origins.add(log.channel); }
    return { levels: new Set(seen.current.levels), origins: new Set(seen.current.origins) };
  }, [events, sessionId]);
  const origins = useMemo(() => channels.filter(value => present.origins.has(value)), [present]);
  const { steps, stepOf } = useMemo(() => deriveSteps(rows, state), [rows, state]);
  const lines = useMemo(() => groupLines(events, stepOf), [events, stepOf]);
  const filter = useMemo(() => ({ levels: levelSel, origins: originSel, needle, facets }), [levelSel, originSel, needle, facets]);
  const passes = useCallback((log: LogEvent) => passesFilter(log, filter), [filter]);
  const filtered = levelSel.size > 0 || originSel.size > 0 || facets.length > 0 || search.trim() !== '';
  // A search, a level or a detail filter may match a line inside a closed group, so they open every group; an origin never splits a group from its lines.
  const openAll = levelSel.size > 0 || facets.length > 0 || search.trim() !== '';
  const counts = useMemo(() => chipCounts(events, filter), [events, filter]);
  const shown = useMemo(() => events.filter(passes).length, [events, passes]);
  const summary = ['Logs', [...originSel].map(id => shortChannelLabels[id]).join(', '), levels.filter(([id]) => levelSel.has(id)).map(([, text]) => text).join(', '), needle && `“${search.trim()}”`].filter(Boolean).join(' · ') + ` — ${shown.toLocaleString('pt-BR')} ${shown === 1 ? 'linha' : 'linhas'}`;
  // The network columns are there while the list shows requests; sorting by duration keeps them, as their header is what undoes it.
  const net = sort.key === 'duration' || (counts.origins.http > 0 && (!originSel.size || originSel.has('http')));
  const sorted = sort.key !== 'time' || sort.dir !== 'asc';
  const items = useMemo(() => sorted ? sortedItems(lines.filter(line => passes(line.members[0])), sort) : buildItems(lines, steps, passes, openAll, opened), [sorted, sort, lines, steps, passes, openAll, opened]);
  const virtualizer = useVirtualizer({ count: items.length, getScrollElement: () => parent.current, estimateSize: () => 24, overscan: 12, getItemKey: index => items[index].key });

  useEffect(() => { if (errorsRequest) { setLevelSel(new Set(['error'])); setOriginSel(new Set()); onErrorsShown?.(); } }, [errorsRequest, onErrorsShown]);
  const toggle = (set: Set<string>, value: string) => { const next = new Set(set); if (!next.delete(value)) next.add(value); return next; };
  const clearFilters = () => { setLevelSel(new Set()); setOriginSel(new Set()); setFacets([]); setSearch(''); };
  const addFacet = useCallback((facet: Facet) => setFacets(current => [...current.filter(item => !(item.key === facet.key && item.value === facet.value)), facet]), []);

  // Like a terminal: stay on the newest line until the user scrolls up to read.
  const totalSize = virtualizer.getTotalSize();
  // Re-run when measured heights change the total: the first jump uses estimated row sizes.
  useEffect(() => { followRef.current = follow; if (follow) setNewCount(0); }, [follow]);
  useEffect(() => { if (visible && follow && !sorted && items.length && totalSize && !holding()) virtualizer.scrollToIndex(items.length - 1, { align: 'end' }); }, [visible, follow, sorted, items.length, totalSize, virtualizer]);
  // A hidden scroller loses its offset: it is kept on the way out and given back on the way in (the end, when following).
  useEffect(() => {
    if (!visible) { savedTop.current = lastTop.current; touching.current.pointer = false; return; }
    if (!follow && savedTop.current) parent.current?.scrollTo({ top: savedTop.current });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only coming back or leaving matters, not following changes.
  }, [visible]);
  const table = useRef<HTMLDivElement>(null);
  // The header sits outside the scroller: its right edge gives way to the scrollbar the rows have.
  useEffect(() => {
    const view = parent.current; if (!view || !table.current) return;
    const box = table.current;
    const measure = () => box.style.setProperty('--log-scroll-w', `${view.offsetWidth - view.clientWidth}px`);
    measure();
    const watch = new ResizeObserver(measure); watch.observe(view);
    return () => watch.disconnect();
  }, [items.length > 0]);
  useEffect(() => { if (sorted) { setFollow(false); parent.current?.scrollTo({ top: 0 }); } else setFollow(true); }, [sorted, sort]);
  const lastTop = useRef(0);
  // Only a hand pauses following (wheel, keys, dragging the scrollbar): the list growing, shrinking or re-measuring rows moves the offset too, and that is no reason to stop.
  const handAt = useRef(0);
  const byHand = () => { handAt.current = performance.now(); };
  function scrolled() {
    const node = parent.current; if (!node || sorted) return;
    const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
    if (atEnd) setFollow(true);
    else if (node.scrollTop < lastTop.current && performance.now() - handAt.current < 400) setFollow(false);
    lastTop.current = node.scrollTop;
  }

  // Reading: the pointer on the list, a text selection in it, or the list scrolled up. Then nothing scrolls by itself and nothing leaves the top.
  const holding = () => touching.current.pointer || selectionInside(parent.current);
  const reading = () => holding() || !followRef.current;
  const toEnd = useRef(() => {});
  toEnd.current = () => { if (items.length) virtualizer.scrollToIndex(items.length - 1, { align: 'end' }); };
  const showLatest = useCallback(() => {
    setNewCount(0);
    if (latest.current && latest.current.length > FOLLOW_LIMIT + TRIM_BLOCK) { latest.current = latest.current.slice(-FOLLOW_LIMIT); setRows(latest.current); }
  }, []);
  // Leaving the list while following goes back to the newest line, with what arrived meanwhile.
  const release = useCallback(() => { if (followRef.current && !holding()) { showLatest(); toEnd.current(); } }, [showLatest]);
  useEffect(() => { document.addEventListener('selectionchange', release); return () => document.removeEventListener('selectionchange', release); }, [release]);

  // A session that ended gets one last read (what it wrote while stopping) and no more polling.
  const ended = terminalStates.has(state ?? '');
  useEffect(() => { if (entries) { latest.current = entries; setRows(entries); setLoading(false); } }, [entries]);
  useEffect(() => {
    if (!sessionActive || entries || !visible) return;
    let active = true;
    let querying = false;
    // A notice that arrives while a read runs is not lost: one more read follows.
    let again = false;
    async function load(): Promise<boolean> {
      if (querying) { again = true; return true; }
      querying = true;
      let answered = false;
      try {
        const previous = latest.current;
        const since = previous?.at(-1)?.id;
        // The first read of a session is two: the newest lines first (the list is on screen in a few tens of milliseconds), then the whole window.
        let first: LogEvent[] | null = null;
        if (!previous) {
          first = await readLogs({ sessionId, limit: QUICK_READ });
          if (!active) return true;
          latest.current = first; setRows(first); setLoading(false);
        }
        const received = first && first.length < QUICK_READ ? [] : await readLogs(since ? { sessionId, limit, since } : { sessionId, limit });
        if (!active) return true;
        // Events are time-ordered by id, so what came after the last one seen is appended and the view keeps its newest `limit`.
        const logs = first ? (first.length < QUICK_READ ? first : received) : since ? keepNewest([...previous!, ...received], reading()) : received;
        const changed = first ? logs !== first : since ? received.length > 0 : !previous || previous.length !== logs.length || previous.some((log, index) => !sameLog(log, logs[index]));
        if (changed) {
          const added = first ? 0 : since ? received.length : countNew(previous, logs);
          latest.current = logs;
          // The list always takes what arrived, as DevTools does: reading only stops it from scrolling by itself, and the new lines are counted.
          setRows(logs);
          if (added && reading()) setNewCount(count => count + added);
        }
        succeeded();
        answered = true;
      } catch {
        if (active) failed(!latest.current);
      } finally {
        querying = false;
        if (active) setLoading(false);
        if (again && active) { again = false; void load(); }
      }
      return answered;
    }
    // Coming back to the tab keeps what was read: only another session starts over.
    if (loadedFor.current !== sessionId) { latest.current = null; loadedFor.current = sessionId; }
    succeeded();
    if (ended) void load();
    const stopWatching = ended ? undefined : watchLogs(sessionId, load);
    return () => { active = false; stopWatching?.(); };
  }, [sessionId, sessionActive, visible, entries, ended, failed, succeeded]);

  /** The whole session from the core, oldest first, a page at a time: the saved file never stops at the lines on screen. */
  async function wholeSession(): Promise<LogEvent[]> {
    const all: LogEvent[] = [];
    for (let since = '1970-01-01T00:00:00.000Z'; ;) {
      const page = await window.runner.invoke('logs.query', { sessionId, limit, since });
      if (!Array.isArray(page) || !page.every((item: unknown) => isLog(item, sessionId))) throw new Error('Invalid logs');
      all.push(...page as LogEvent[]);
      const last = (page as LogEvent[]).at(-1)?.id;
      if (page.length < limit || !last) return all;
      since = last;
    }
  }

  async function exportLogs() {
    if (saving) return;
    setSaving(true); setNotice('Salvando os logs…');
    try {
      // Requests go with their full detail (headers and bodies), loaded a few at a time so the window stays responsive.
      const source = entries || rows.length < limit ? events : (await wholeSession().catch(() => rows)).filter(log => !isTiming(log));
      // Saving keeps the device's native log too: only the screen leaves it out by default.
      const all = source.filter(log => passesFilter(log, { ...filter, native: true }));
      const requests: Record<string, Detail> = {};
      const wanted = all.filter(log => log.channel === 'http' && log.id);
      for (let at = 0; at < wanted.length; at += 20) {
        await Promise.all(wanted.slice(at, at + 20).map(async log => {
          const detail = await window.runner.invoke('session.request', { sessionId, id: log.id }).catch(() => null) as Detail | null;
          if (detail) requests[log.id!] = detail;
        }));
      }
      const report = sessionReport({ title: label || fileName, facts: about, events: all, requests, generatedAt: new Date().toISOString() });
      setSaved(await saveFile(sessionId, 'md', fileName, new TextEncoder().encode(report + '\n')));
      setNotice('');
    } catch (error) { setNotice(explain(error)); }
    finally { setSaving(false); }
  }

  const originWidth = Math.max(4, ...origins.map(value => shortChannelLabels[value]?.length ?? 0));
  const chip = (group: 'level' | 'origin', id: string, text: string, count: number, on: boolean) =>
    <button key={id} type="button" className="chip" aria-pressed={on} onClick={() => (group === 'level' ? setLevelSel : setOriginSel)(current => toggle(current, id))}>{group === 'level' ? <LevelMark level={id} /> : <OriginIcon origin={id} />}{text}<span className="count">{count}</span></button>;

  /** The buttons at the end of the detail: a request lists every form in one "Copiar" menu (cURL in the form of this computer's shell); an event as its message, with its stack, as the object and as all of it. */
  function actionsOf(members: LogEvent[]): { actions: CopyAction[]; menu?: CopyAction[] } {
    const first = members[0];
    const all: CopyAction = { id: 'line', label: 'Copiar tudo', Icon: Copy, text: () => members.map(lineText).join('\n') + (first.channel === 'http' && loaded ? `\n${requestAsText(loaded)}` : '') };
    if (first.channel === 'http' && first.id) {
      const detail = loaded;
      const of = (build: (value: Detail) => string | null) => detail ? () => build(detail) : null;
      return { actions: [],
        menu: [{ id: 'curl', label: 'Copiar cURL', Icon: Terminal, text: of(hostIsWindows ? curlWindows : curlCommand) }, { id: 'fetch', label: 'Copiar como fetch', Icon: Braces, text: of(fetchCode) },
          { id: 'url', label: 'Copiar URL', Icon: Link, text: detail?.url ?? null }, { id: 'response', label: 'Copiar resposta', Icon: FileDown, text: of(responseCopyText) },
          { id: 'request', label: 'Copiar requisição', Icon: FileUp, text: of(requestCopyText) }, { id: 'exchange', label: 'Copiar requisição e resposta', Icon: Copy, text: of(requestAsText) }, all] };
    }
    const message = plain(first.message).trim();
    const stack = detailAsText(first.detail);
    const actions: CopyAction[] = [{ id: 'message', label: 'Copiar mensagem', Icon: Copy, text: message }];
    if (stack) actions.push({ id: 'stack', label: 'Copiar com a pilha', Icon: Terminal, text: `${message}\n${stack}` });
    const objects = first.detail?.args ?? (first.channel === 'http' ? null : textArgs(message)?.filter(part => typeof part !== 'string'));
    if (objects?.length) actions.push({ id: 'object', label: 'Copiar objeto', Icon: Braces, text: () => argsAsJson(objects) });
    if (members.length > 1) actions.push(all);
    return { actions };
  }

  function renderItem(item: Item) {
    if (item.kind === 'step') {
      const { step } = item;
      return <button type="button" className="log-line log-step" aria-expanded={item.open} disabled={openAll} data-state={step.state}
        onClick={() => setOpened(current => new Map(current).set(step.key, !item.open))}>
        <time dateTime={step.ts}>{time(step.ts)}</time>
        <StepIcon state={step.state} />
        <span className="log-origin"><OriginIcon origin={step.channel} />{shortChannelLabels[step.channel]}</span>
        <span className="log-step-name">{step.name}</span>
        <span className="log-meta"><span>{item.count} {item.count === 1 ? 'linha' : 'linhas'}</span>{step.seconds !== undefined && <span>{seconds(step.seconds)}</span>}</span>
      </button>;
    }
    if (item.kind === 'group') {
      const { line: head } = item, first = head.members[0];
      return <button type="button" className="log-line log-step log-group" aria-expanded={item.open} disabled={openAll} style={{ '--depth': item.depth } as CSSProperties}
        onClick={() => setOpened(current => new Map(current).set(item.key, !item.open))}>
        <time dateTime={first.ts}>{time(first.ts)}</time>
        <LevelIcon severity={first.severity} />
        <span className="log-origin"><OriginIcon origin={first.channel} />{shortChannelLabels[first.channel]}</span>
        <span className="log-step-name"><Highlight text={preview(first.message).first} needle={needle} /> <span className="log-count">({item.count})</span></span>
      </button>;
    }
    const { members } = item.line;
    const last = members[members.length - 1];
    const key = item.line.key;
    const picked = selected?.key === key;
    const http = httpParts(last);
    return <button type="button" className="log-line" aria-label={http ? `${http.method} ${http.path}${http.query} ${http.status}${last.detail?.viaServiceWorker ? ' via service worker' : ''}` : undefined} aria-pressed={picked} data-selected={picked || undefined} style={item.depth ? { '--depth': item.depth } as CSSProperties : undefined}
      onClick={() => { if (selectedText()) return; setLoaded(null); setSelected(current => current?.key === key ? null : item.line); }}>
      <Cells log={last} needle={needle} net={net} count={occurrences(members)} />
    </button>;
  }

  const closeDetail = () => { setSelected(null); setLoaded(null); };
  function moveSelection(delta: number) {
    const lineItems = items.filter((item): item is Extract<Item, { kind: 'line' }> => item.kind === 'line');
    const at = lineItems.findIndex(item => item.key === selected?.key);
    const next = lineItems[at + delta];
    if (!next) return;
    setLoaded(null); setSelected(next.line);
    virtualizer.scrollToIndex(items.indexOf(next), { align: 'auto' });
  }
  function keyboard(event: React.KeyboardEvent) {
    if (!selected) return;
    if (event.key === 'Escape') { event.preventDefault(); closeDetail(); return; }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !(event.target as HTMLElement).closest('input, textarea, select, [role="separator"]')) { event.preventDefault(); moveSelection(event.key === 'ArrowDown' ? 1 : -1); }
  }

  const detail = selected && (() => {
    const first = selected.members[0];
    const fail = () => setNotice('Não foi possível copiar.');
    const when = new Date(first.ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).concat(`.${String(new Date(first.ts).getMilliseconds()).padStart(3, '0')}`);
    const http = first.channel === 'http' && first.id;
    return <LogFlyout title={http ? `${httpParts(first)?.method ?? 'HTTP'} ${httpParts(first)?.path ?? ''}` : preview(first.message).first || 'Evento'} onClose={closeDetail} onFail={fail} onFacet={addFacet} {...actionsOf(selected.members)}>
      {http ? <RequestDetail sessionId={sessionId} id={first.id as string} host={first.detail?.host} onFail={fail} onLoad={setLoaded} /> : <dl className="log-fields">
          <Field label="Nível" value={levelLabels[first.severity]} onFail={fail} facet={{ key: 'level', value: facetValue(first, 'level') }} />
          <Field label="Origem" value={shortChannelLabels[first.channel]} onFail={fail} facet={{ key: 'origin', value: first.channel }} />
          <Field label="Hora" value={when} onFail={fail} />
          {first.source && <Field label="Fonte" value={first.source} onFail={fail} facet={{ key: 'source', value: first.source }} />}
          {first.code && <Field label="Código" value={first.code} onFail={fail} facet={{ key: 'code', value: first.code }} />}
          {first.detail?.group && <Field label="Grupo" value={first.detail.group.path.join(' › ')} onFail={fail} />}
          {first.detail?.url && <Field label="Origem do código" value={`${first.detail.url}${first.detail.line ? `:${first.detail.line}` : ''}`} onFail={fail} />}
          {first.channel === 'activity' && first.detail && (() => { const outcome = [first.detail.ok !== undefined && (first.detail.ok ? 'Deu certo' : 'Não deu certo'), first.detail.ms !== undefined && `${first.detail.ms} ms`].filter(Boolean).join(' · '); if (!outcome) return null; return <Field label="Resultado" value={outcome} onFail={fail}><span data-testid="activity-detail">{outcome}</span></Field>; })()}
          <Field label="Mensagem" value={plain(first.message).trim()} onFail={fail}><pre className="log-full"><Highlight text={plain(first.message).trim()} needle={needle} /></pre></Field>
      </dl>}
      {first.detail?.times && <p className="log-code" data-testid="sw-times">{first.detail.times.length} ocorrências: {first.detail.times.map(time).join(' · ')}</p>}
      {(() => { const args = first.detail?.args ?? (first.channel === 'http' ? null : textArgs(plain(first.message))); return args && <ValueTree args={args} />; })()}
      {first.detail && first.channel !== 'activity' && <StackTrace detail={first.detail} />}
      {selected.members.length > 1 && <ol className="log-occurrences" aria-label={`${selected.members.length} ocorrências`}>{selected.members.slice(-MAX_OCCURRENCES).map((log, at) => <li key={at} className="log-occurrence"><Cells log={log} needle={needle} net={net} /></li>)}</ol>}
      {selected.members.length > MAX_OCCURRENCES && <p className="log-code">Mostrando as últimas {MAX_OCCURRENCES} de {selected.members.length} ocorrências. Copiar tudo leva todas.</p>}
    </LogFlyout>;
  })();

  return <section aria-labelledby="logs-title" className="logs-panel" onKeyDown={keyboard}>
    <h2 id="logs-title" className="sr-only">{label ? `Logs de ${label}` : 'Logs da sessão'}</h2>
    <div className="logs-bar">
      <input type="search" aria-label="Buscar nos logs" placeholder="Buscar nos logs" value={search} onChange={event => setSearch(event.target.value)} />
      {(!follow || newCount > 0) && !sorted && <button type="button" className="link" data-testid="log-follow" onClick={() => { showLatest(); setFollow(true); }}><ArrowDownToLine size={16} aria-hidden="true" />{newCount > 0 ? `${newCount} ${newCount === 1 ? 'nova linha' : 'novas linhas'}` : 'Ir para o fim'}</button>}
      <button type="button" className="logs-save" onClick={() => { void exportLogs(); }} disabled={saving || !rows.some(passes)}><FileDown size={16} aria-hidden="true" />Salvar logs</button>
    </div>
    {(present.levels.size > 0 || originSel.size > 0 || facets.length > 0) && <div className="log-filters">
      <fieldset className="chip-set"><legend className="sr-only">Nível</legend>{levels.filter(([id]) => present.levels.has(id) || levelSel.has(id)).map(([id, text]) => chip('level', id, text, counts.levels[id], levelSel.has(id)))}</fieldset>
      {(origins.length > 1 || originSel.size > 0) && <fieldset className="chip-set"><legend className="sr-only">Origem</legend>{origins.map(id => chip('origin', id, shortChannelLabels[id], counts.origins[id], originSel.has(id)))}
        {(origins.some(id => quietChannels.has(id)) || events.some(bridgeLine)) && <Hint label="Linhas ocultas" text="Para não poluir a leitura, duas fontes que registram o tempo todo ficam ocultas: o log do sistema do aparelho (Nativo) e as chamadas de plugin do Capacitor no App, as linhas “native” e “result” de cada plugin. Os erros delas aparecem sempre. Para ver tudo, marque Nativo ou App, escolha um nível ou busque um texto. Salvar logs leva tudo." />}</fieldset>}
      {facets.length > 0 && <ul className="chip-set facet-chips" aria-label="Filtros do detalhe">{facets.map(facet => <li key={`${facet.key}-${facet.value}-${facet.mode}`}><button type="button" className="chip" data-mode={facet.mode} aria-label={`Remover filtro: ${facet.mode === 'only' ? 'só' : 'sem'} ${facetLabels[facet.key]} ${facet.value}`} onClick={() => setFacets(current => current.filter(item => item !== facet))}>
        {facet.mode === 'only' ? <ListFilter size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}{facet.mode === 'only' ? 'Só' : 'Sem'} {facetLabels[facet.key]}: {facetShown(facet)}<X size={12} aria-hidden="true" /></button></li>)}</ul>}
      {filtered && <button type="button" className="link" onClick={clearFilters}><FilterX size={14} aria-hidden="true" />Limpar filtros</button>}
    </div>}
    {(present.levels.size > 0 || originSel.size > 0) && <p className="sr-only" data-testid="log-summary">{summary}</p>}
    {filtered && rows.length === limit && <p className="hint log-limit">A busca e os filtros valem para as últimas {limit.toLocaleString('pt-BR')} linhas.</p>}
    {loading && <Skeleton label="Carregando logs…" rows={4} />}
    {showNotice && <p role="status" className="notice" data-tone="warn">{pollStalledText}</p>}
    <p aria-live="polite" className="hint log-notice">{notice}</p>
    {saved && <SavedNotice saved={saved} />}
    <p id={scrollHintId} className="sr-only">Use as setas ou Page Down para rolar os logs.</p>
    <div className="logs-body" data-detail={selected ? 'open' : undefined}>
    <div className="log-list">
    <div ref={table} className="log-table" data-net={net} style={{ '--log-origin': `calc(${originWidth}ch + 14px + var(--space-1) + var(--space-1))` } as CSSProperties}>
      {present.levels.size > 0 && <div className="log-head" data-testid="log-head">
        <SortHead id="time" label="Hora" sort={sort} onSort={setSort} />
        <span>Nível</span><span>Origem</span>
        {net ? <>
          <span className="col-method">Método</span><span>Mensagem</span><span className="log-num">Status</span>
          <SortHead id="duration" label="Duração (ms)" sort={sort} onSort={setSort} className="log-num col-ms" /><span className="log-num col-size">Tamanho</span>
        </> : <><span>Mensagem</span><span /></>}
      </div>}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado. */}
      <div ref={parent} role="log" aria-live="off" aria-label="Logs da sessão" aria-describedby={scrollHintId} tabIndex={0} data-testid="log-view" className="log-view" onScroll={scrolled} onWheel={event => { if (event.deltaY < 0) byHand(); }} onKeyDown={event => { if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) byHand(); }} onPointerDown={byHand}
        onPointerEnter={() => { touching.current.pointer = true; }} onPointerLeave={() => { touching.current.pointer = false; release(); }}>
        {!items.length && !loading && !stalled && <p className="log-empty">{needle ? 'Nenhum log contém esse texto.' : filtered ? 'Nenhum log para estes filtros.' : 'Ainda não há logs. Eles aparecem aqui assim que a sessão começa a rodar.'}</p>}
        <div style={{ height: totalSize, position: 'relative' }}>
          {(visible ? virtualizer.getVirtualItems() : []).map(row => {
            const item = items[row.index];
            return <div key={row.key} data-index={row.index} ref={virtualizer.measureElement} className="log-row"
              style={{ transform: `translateY(${row.start}px)` }}>
              {renderItem(item)}
            </div>;
          })}
        </div>
      </div>
    </div>
    </div>
    {detail}
    </div>
  </section>;
}
