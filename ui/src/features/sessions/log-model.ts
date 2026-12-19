import type { LogDetail } from './ValueTree';

export type LogEvent = { id?: string; sessionId: string; ts: string; channel: string; severity: string; message: string; code?: string; detail?: LogDetail; lines?: string[]; count?: number; source?: string };
export const occurrences = (members: LogEvent[]) => members.reduce((sum, log) => sum + (log.count ?? 1), 0);
export type Level = 'error' | 'warn' | 'info' | 'debug';
export type StepState = 'running' | 'done' | 'failed';
export type Step = { key: string; name: string; state: StepState; ts: string; channel: string; seconds?: number };
export type Line = { key: string; members: LogEvent[]; step?: string };
export type Item = { kind: 'step'; key: string; step: Step; count: number; open: boolean } | { kind: 'group'; key: string; line: Line; count: number; open: boolean; depth: number } | { kind: 'line'; key: string; line: Line; nested: boolean; depth: number };

export const channels = ['runner', 'build', 'console', 'http', 'analytics', 'android', 'ios', 'activity'];
export const severities = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'];
export const levels: readonly [Level, string, readonly string[]][] = [['error', 'Erros', ['error', 'fatal']], ['warn', 'Avisos', ['warn']], ['info', 'Info', ['info']], ['debug', 'Depuração', ['debug', 'trace']]];
export const levelOf = (log: LogEvent): Level => levels.find(([, , members]) => members.includes(log.severity))![0];

// Tried only where a word starts: from every position, a long line without spaces (JSON, tokens) costs quadratic time and froze the list.
export const tidy = (message: string) => message.replace(/(?<!\S)\S*\/deps\/[0-9a-f]{64}\/node_modules\//g, 'node_modules/');

const ansi = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;
export const plain = (message: string) => tidy(message).replace(ansi, '').replace(/\r\n?/g, '\n');
export function preview(message: string) {
  const lines = plain(message).split('\n').map(text => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { first: lines[0] ?? '', more: Math.max(0, lines.length - 1) };
}

/** The text a search looks in, worked out once per event: typing then only runs `includes` over strings that are already lowercase. */
const searchTexts = new WeakMap<LogEvent, string>();
export const searchable = (log: LogEvent) => {
  let text = searchTexts.get(log);
  if (text === undefined) { text = `${log.code ?? ''} ${plain(log.message)}`.toLowerCase(); searchTexts.set(log, text); }
  return text;
};

/** "Mostrar só isso" / "Esconder isso" on a field of the detail: one value of one field, kept as a removable chip. */
export type FacetKey = 'level' | 'origin' | 'status' | 'method' | 'host' | 'code' | 'source';
export type Facet = { key: FacetKey; value: string; mode: 'only' | 'hide' };
export const facetLabels: Record<FacetKey, string> = { level: 'Nível', origin: 'Origem', status: 'Status', method: 'Método', host: 'Servidor', code: 'Código', source: 'Fonte' };
export function facetValue(log: LogEvent, key: FacetKey): string {
  switch (key) {
    case 'level': return levelOf(log);
    case 'origin': return log.channel;
    case 'status': return httpParts(log)?.status ?? '';
    case 'method': return httpParts(log)?.method ?? '';
    case 'host': return log.detail?.host ?? '';
    case 'code': return log.code ?? '';
    default: return log.source ?? '';
  }
}
const passesFacets = (log: LogEvent, facets: readonly Facet[]) => {
  const only = new Map<FacetKey, boolean>();
  for (const { key, value, mode } of facets) {
    const same = facetValue(log, key) === value;
    if (mode === 'hide') { if (same) return false; } else only.set(key, (only.get(key) ?? false) || same);
  }
  return [...only.values()].every(Boolean);
};

export type LogFilter = { levels: ReadonlySet<string>; origins: ReadonlySet<string>; needle: string; facets?: readonly Facet[]; native?: boolean };
/** The device's own system log (Nativo). */
export const quietChannels: ReadonlySet<string> = new Set(['android', 'ios']);
const BRIDGE = /^(native|result) [\w$]+\.[\w$]+ \(#\d+\)$/;
/** Capacitor's bridge echoing every plugin call into the app's console: a collapsed group "native Plugin.method (#id)" on the way and "result Plugin.method (#id)" on the way back, with the options inside. */
export const bridgeLine = (log: LogEvent) => log.channel === 'console' && (BRIDGE.test(log.message) || (log.detail?.group?.path ?? []).some((title: string) => BRIDGE.test(title)));
/** What runs all the time and drowns network, analytics and the app's own messages: as in Logcat (the app's process) and DevTools, its errors always show and the rest when its chip (Nativo, App), a level or a search asks for it. */
export const quiet = (log: LogEvent) => quietChannels.has(log.channel) || bridgeLine(log);
/** One rule for what the list shows, what the chip counts promise and what Save exports. */
export const passesFilter = (log: LogEvent, { levels: levelSel, origins, needle, facets = [], native = false }: LogFilter) =>
  (levelSel.size ? levelSel.has(levelOf(log)) : log.severity !== 'trace')
  && (origins.size ? origins.has(log.channel) : native || levelSel.size > 0 || Boolean(needle) || !quiet(log) || ['error', 'fatal'].includes(levelOf(log)))
  && (!needle || searchable(log).includes(needle)) && (!facets.length || passesFacets(log, facets));

/** What choosing each chip would show with the other filters (search included) kept, so a number never promises hidden lines. */
export function chipCounts(events: LogEvent[], filter: LogFilter) {
  const without = (drop: 'levels' | 'origins') => (log: LogEvent) => passesFilter(log, { ...filter, ...(drop === 'levels' ? { levels: new Set<string>(levels.map(([id]) => id)) } : { origins: new Set<string>(), native: true }) });
  const byLevel = events.filter(without('levels')), byOrigin = events.filter(without('origins'));
  return {
    levels: Object.fromEntries(levels.map(([id]) => [id, byLevel.filter(log => levelOf(log) === id).length])),
    origins: Object.fromEntries(channels.map(id => [id, byOrigin.filter(log => log.channel === id).length])),
  };
}

const phaseNames: Record<string, string> = {
  PHASE_LINKED_START: 'Projetos ligados', PHASE_LINKED_PROVIDER: 'Projeto ligado', PHASE_LINKED_WAIT: 'Esperando o projeto ligado', PHASE_STAGE_SOURCE: 'Copiar o código', PHASE_NODE_INSTALL: 'Instalar o Node', PHASE_DEPENDENCIES: 'Dependências',
  PHASE_CONFIG: 'Configuração do ambiente', PHASE_SERVER: 'Servidor', PHASE_BUILD_REUSED: 'Compilação reaproveitada', PHASE_BUILD: 'Gerar o app',
  PHASE_ARTIFACT: 'Guardar o app', PHASE_DEVICE: 'Aparelho', PHASE_INSTALL: 'Instalar o app', PHASE_FIRST_REQUEST: 'Primeira tela', PHASE_APP_OBSERVE: 'Observar o app',
};
const timing = /levou (\d+(?:\.\d+)?) s\.$/;
export const isTiming = (log: LogEvent) => log.code === 'PHASE_TIMING';
const startsStep = (log: LogEvent) => log.channel === 'runner' && /^PHASE_/.test(log.code ?? '') && !isTiming(log);
const inStep = (log: LogEvent) => (log.channel === 'runner' && log.code !== 'APP_NAVIGATED') || log.channel === 'build';
const starting = new Set(['CREATED', 'STAGING', 'STARTING', 'CHECKING']);
const stopped = new Set(['FAILED', 'BLOCKED']);

export function deriveSteps(rows: LogEvent[], sessionState = '') {
  const steps = new Map<string, Step>();
  const stepOf = new Map<LogEvent, string>();
  const failedStep = new Set<string>();
  let current: Step | undefined;
  let last: Step | undefined;
  for (const log of rows) {
    if (startsStep(log)) {
      const base = `${log.ts}|${log.code}`;
      let key = base;
      for (let at = 2; steps.has(key); at++) key = `${base}#${at}`;
      current = last = { key, name: phaseNames[log.code!] ?? log.message.replace(/\s*\(.*$/, '').replace(/[.:]$/, '').slice(0, 60), state: 'done', ts: log.ts, channel: log.channel };
      steps.set(key, current);
    } else if (isTiming(log)) {
      const seconds = last ? timing.exec(log.message) : null;
      if (last && seconds) last.seconds = Number(seconds[1]);
      current = undefined;
      continue;
    } else if (!inStep(log)) current = undefined;
    if (current && inStep(log)) {
      stepOf.set(log, current.key);
      if (levelOf(log) === 'error') failedStep.add(current.key);
    }
  }
  for (const step of steps.values()) if (failedStep.has(step.key)) step.state = 'failed';
  if (last && last.seconds === undefined && last.state !== 'failed') last.state = stopped.has(sessionState) ? 'failed' : starting.has(sessionState) ? 'running' : 'done';
  return { steps, stepOf };
}

const groupOf = (log: LogEvent) => log.detail?.group;
const sameGroup = (a: LogEvent, b: LogEvent) => !groupOf(a)?.start && !groupOf(b)?.start && groupOf(a)?.path.join('\n') === groupOf(b)?.path.join('\n');
const same = (a: LogEvent, b: LogEvent) => sameGroup(a, b) && a.channel === b.channel && a.severity === b.severity && a.code === b.code && a.message === b.message;

export function groupLines(events: LogEvent[], stepOf: Map<LogEvent, string>): Line[] {
  const lines: Line[] = [];
  const seen = new Map<string, number>();
  for (const log of events) {
    const step = stepOf.get(log);
    const last = lines[lines.length - 1];
    if (last && log.channel !== 'http' && last.step === step && same(last.members[0], log)) { last.members.push(log); continue; }
    const base = `${log.id ?? ''}|${log.ts}|${log.channel}|${log.message}`;
    const at = (seen.get(base) ?? 0) + 1;
    seen.set(base, at);
    lines.push({ key: at > 1 ? `${base}#${at}` : base, members: [log], step });
  }
  return lines;
}

/** A console group is a level of its own, as in DevTools: the line that opens it owns the lines after it that carry its title; one that starts collapsed stays closed until opened, and a search or filter opens them all. */
function foldGroups(lines: Line[], forceOpen: boolean, opened: Map<string, boolean>, nested: boolean): Item[] {
  const items: Item[] = [];
  const open: Extract<Item, { kind: 'group' }>[] = [];
  for (const line of lines) {
    const group = groupOf(line.members[0]);
    open.length = Math.min(open.length, group ? group.path.length - (group.start ? 1 : 0) : 0);
    for (const parent of open) parent.count++;
    const hidden = open.some(parent => !parent.open);
    if (group?.start) {
      const item: Extract<Item, { kind: 'group' }> = { kind: 'group', key: line.key, line, count: 0, open: forceOpen || (opened.get(line.key) ?? !group.collapsed), depth: open.length };
      if (!hidden) items.push(item);
      open.push(item);
    } else if (!hidden) items.push({ kind: 'line', key: line.key, line, nested, depth: open.length });
  }
  return items;
}

export function buildItems(lines: Line[], steps: Map<string, Step>, passes: (log: LogEvent) => boolean, forceOpen: boolean, opened: Map<string, boolean>): Item[] {
  const items: Item[] = [];
  const visible = lines.filter(line => passes(line.members[0]));
  for (let at = 0; at < visible.length;) {
    const step = visible[at].step ? steps.get(visible[at].step!) : undefined;
    let end = at;
    while (end < visible.length && visible[end].step === visible[at].step) end++;
    const chunk = visible.slice(at, end);
    if (!step) items.push(...foldGroups(chunk, forceOpen, opened, false));
    else {
      const open = forceOpen || (opened.get(step.key) ?? step.state !== 'done');
      items.push({ kind: 'step', key: step.key, step, count: chunk.reduce((sum, line) => sum + line.members.length, 0), open });
      if (open) items.push(...foldGroups(chunk, forceOpen, opened, true));
    }
    at = end;
  }
  return items;
}

const httpShape = /^(\S+) (\d{3}|falhou|sem resposta) (.*?)(?: · (\d+) ms)?(?: · via service worker)?$/;
export type Http = { method: string; status: string; path: string; query: string; ms?: string };
export function httpParts(log: LogEvent): Http | null {
  if (log.channel !== 'http') return null;
  const match = httpShape.exec(log.message);
  if (!match) return null;
  const cut = match[3].indexOf('?');
  return { method: match[1], status: match[2], path: cut < 0 ? match[3] : match[3].slice(0, cut), query: cut < 0 ? '' : match[3].slice(cut), ms: match[4] };
}
const statusTexts: Record<number, string> = { 200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 301: 'Moved Permanently', 302: 'Found', 304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed', 408: 'Request Timeout', 409: 'Conflict', 410: 'Gone', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
/** The status as DevTools writes it: the number and its standard text (200 OK, 404 Not Found). */
export const statusLabel = (status: number) => statusTexts[status] ? `${status} ${statusTexts[status]}` : String(status);
export const statusTone = (status: string) => /^\d/.test(status) ? `${status[0]}xx` : status === 'falhou' ? 'fail' : 'none';

export const time = (ts: string) => { const date = new Date(ts); return Number.isNaN(date.getTime()) ? ts : `${date.toLocaleTimeString('pt-BR')}.${String(date.getMilliseconds()).padStart(3, '0')}`; };
export const bytes = (value: number) => {
  const shown = (amount: number) => (amount < 10 ? amount.toFixed(1) : String(Math.round(amount))).replace('.', ',');
  return value < 1024 ? `${value} B` : value < 1048576 ? `${shown(value / 1024)} KB` : `${shown(value / 1048576)} MB`;
};
export const seconds = (value: number) => `${value < 10 ? value.toFixed(1).replace('.', ',') : Math.round(value)} s`;
