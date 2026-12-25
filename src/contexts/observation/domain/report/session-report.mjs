// @ts-check
import { hasEnded, stateLabel } from '../../../../shared/domain/sessions/session-states.mjs';
// The one Markdown a session leaves in a file: Salvar logs and the evidence folder both come from here. Nothing is masked or cut.

const ANSI = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;
const JSON_TEXT_MAX = 1_000_000;
const HTTP = /^(\S+) (\d{3}|falhou|sem resposta) (.*?)(?: · (\d+) ms)?(?: · via service worker)?$/;
const FAILED = ['error', 'fatal'];

// Tried only where a word starts: from every position, a long line without spaces (JSON, tokens) costs quadratic time.
export const tidy = (/** @type {string} */ message) => message.replace(/(?<!\S)\S*\/deps\/[0-9a-f]{64}\/node_modules\//g, 'node_modules/');
export const plain = (/** @type {string} */ message) => tidy(message).replace(ANSI, '').replace(/\r\n?/g, '\n');
export const PLATFORM_NAMES = Object.freeze({ web: 'Navegador', android: 'Android', ios: 'iPhone' });
export const dateTime = (/** @type {string} */ ts) => { const date = new Date(ts); return Number.isNaN(date.getTime()) ? ts : date.toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'medium' }); };
export const clock = (/** @type {string} */ ts) => { const date = new Date(ts); return Number.isNaN(date.getTime()) ? ts : `${date.toLocaleTimeString('pt-BR')}.${String(date.getMilliseconds()).padStart(3, '0')}`; };

/** The parts of an `http` line (`GET 200 /path?q=1 · 5 ms`), or null. @param {string} message */
export function parseHttp(message) {
  const match = HTTP.exec(message);
  if (!match) return null;
  const cut = match[3].indexOf('?');
  return { method: match[1], status: match[2], path: cut < 0 ? match[3] : match[3].slice(0, cut), query: cut < 0 ? '' : match[3].slice(cut), ms: match[4] };
}

/** The object or array a string holds as JSON (an API answer logged as text), or undefined. @param {string} text */
export function jsonValue(text) {
  const start = text.trimStart()[0];
  if ((start !== '{' && start !== '[') || text.length > JSON_TEXT_MAX) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

/** @param {any} node */
const toValue = node => node === null || typeof node !== 'object' ? (typeof node === 'string' ? jsonValue(node) ?? node : node) : '$' in node ? node.$ : '$a' in node ? node.p.map(toValue) : Object.fromEntries(node.p.map((/** @type {[string, any]} */ [key, item]) => [key, toValue(item)]));
/** The console values as saved and copied: a string that holds JSON is the JSON itself. @param {any[]} args */
export const argsAsJson = args => JSON.stringify(args.length === 1 ? toValue(args[0]) : args.map(toValue), null, 2);

/** The call stack under a line, as plain text. @param {any} [detail] */
export const detailAsText = detail => (detail?.stack ?? []).map((/** @type {any} */ frame) => `    em ${frame.function || '(anônima)'} (${frame.url}:${frame.line}:${frame.column})`).join('\n')
  || (detail?.url ? `    em ${detail.url}${detail.line ? `:${detail.line}` : ''}` : '');

/**
 * The header every saved file of a session opens with, in the same fields and order: Salvar logs and session_evidence both ask here.
 * @param {{ state?: string, reason?: string, platform?: string, stage?: string, device?: string, sourceMode?: string, ref?: string, branch?: string, commitSha?: string, createdAt?: string, updatedAt?: string }} session
 * @param {{ project?: string }} [names]
 * @returns {[string, string][]}
 */
export function reportFacts(session, { project = '' } = {}) {
  const local = session.sourceMode === 'local' || !session.ref;
  const branch = local ? [session.branch, '(pasta do projeto)'].filter(Boolean).join(' ') : session.ref ?? '';
  const platform = session.platform ?? '';
  return [['Projeto', project], ['Branch', branch], ['Commit', session.commitSha ?? ''], ['Ambiente', session.stage ?? ''],
    ['Plataforma', Object.hasOwn(PLATFORM_NAMES, platform) ? PLATFORM_NAMES[/** @type {'web'} */ (platform)] : platform], ['Aparelho', session.device ?? ''],
    ['Início', session.createdAt ? dateTime(session.createdAt) : ''], ['Fim', hasEnded(session) && session.updatedAt ? dateTime(session.updatedAt) : 'em andamento'],
    ['Estado', session.state ? stateLabel(session.state) : '']];
}

const fence = (/** @type {string} */ text, lang = '') => {
  const ticks = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map(run => run.length + 1)));
  return `${ticks}${lang}\n${text}\n${ticks}`;
};
const indent = (/** @type {string} */ text) => text.split('\n').map(line => `  ${line}`).join('\n');
const cell = (/** @type {string} */ text) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const count = (/** @type {number} */ total, /** @type {string} */ one, /** @type {string} */ many) => `${total} ${total === 1 ? one : many}`;
const section = (/** @type {string} */ title, /** @type {string[]} */ body) => body.length ? [`## ${title}`, '', ...body, ''] : [];

/** One log line: a bullet, with what does not fit on a line (several lines, JSON, console values, stack) in blocks below. @param {any} log */
function entry(log) {
  const text = plain(log.message ?? '');
  const json = jsonValue(text);
  const head = `- ${clock(log.ts)} · ${log.channel}${log.code ? ` · ${log.code}` : ''}${log.severity === 'warn' ? ' · aviso' : ''}`;
  const blocks = [];
  if (json !== undefined) blocks.push(fence(JSON.stringify(json, null, 2), 'json'));
  else if (text.includes('\n')) blocks.push(fence(text));
  const stack = detailAsText(log.detail);
  if (stack) blocks.push(fence(stack.replace(/^ {4}/gm, '')));
  if (log.detail?.args?.length) blocks.push(fence(argsAsJson(log.detail.args), 'json'));
  return [json === undefined && !text.includes('\n') ? `${head} · ${text}` : head, ...blocks.map(indent)].join('\n');
}

/** @param {any} body */
const bodyBlock = body => body.kind === 'empty' ? '(vazio)' : body.kind === 'unavailable' ? '(conteúdo não disponível: o aparelho não o entregou)'
  : body.kind === 'binary' ? `${body.contentType ?? 'binário'} · ${body.size} bytes (arquivo não incluído)` : fence(body.text ?? '', body.kind === 'json' ? 'json' : '');
/** @param {Record<string, string>} headers */
const headersBlock = headers => Object.entries(headers ?? {}).length ? fence(Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join('\n')) : '(nenhum)';

/** @param {any} detail @param {string} anchor */
const requestDetail = (detail, anchor) => [`### ${anchor}`, '', `${detail.method} ${detail.url}`, '',
  detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : `Status: ${detail.status ?? 'sem resposta'}${detail.durationMs === undefined ? '' : ` · ${Math.round(detail.durationMs)} ms`}`, '',
  '**Cabeçalhos da requisição**', '', headersBlock(detail.requestHeaders), '', '**Enviado**', '', bodyBlock(detail.request), '',
  '**Cabeçalhos da resposta**', '', headersBlock(detail.responseHeaders), '', '**Resposta**', '', bodyBlock(detail.response), ''];

/** What went wrong in the lines of a session: errors the app or the Runner told, and requests that failed. @param {any[]} events */
export const failuresOf = events => ({
  errors: events.filter(log => FAILED.includes(log.severity) && log.channel !== 'http' && log.channel !== 'activity'),
  requests: events.filter(log => { if (log.channel !== 'http') return false; const http = parseHttp(log.message); return !http || !/^[123]/.test(http.status); }),
});

/**
 * @param {{ title: string, facts: [string, string][], events: any[], requests?: Record<string, any>, requestLink?: (id: string) => string | undefined,
 *   notes?: string, files?: string[], brief?: boolean, generatedAt: string }} input
 */
export function sessionReport({ title, facts, events, requests = {}, requestLink, notes, files = [], brief = false, generatedAt }) {
  const net = events.filter(log => log.channel === 'http');
  const agent = events.filter(log => log.channel === 'activity');
  const { errors, requests: failedRequests } = failuresOf(events);
  const rest = events.filter(log => !['http', 'activity'].includes(log.channel) && !FAILED.includes(log.severity));
  const rows = net.map((log, at) => {
    const http = parseHttp(log.message);
    const link = log.id && requests[log.id] ? `[detalhe](#requisicao-${at + 1})` : log.id && requestLink?.(log.id) ? `[detalhe](${requestLink(log.id)})` : '';
    return `| ${clock(log.ts)} | ${http?.method ?? ''} | ${cell(http ? `${http.path}${http.query}` : plain(log.message))}${log.detail?.host ? ` (${cell(log.detail.host)})` : ''} | ${http?.status ?? ''} | ${http?.ms ?? ''} | ${link} |`;
  });
  const details = net.flatMap((log, at) => log.id && requests[log.id] ? requestDetail(requests[log.id], `requisicao-${at + 1}`) : []);
  return [
    `# ${title}`, '',
    ...facts.filter(([, value]) => value).map(([name, value]) => `- ${name}: ${value}`),
    `- Gerado em: ${dateTime(generatedAt)}`, '',
    ...(notes ? ['## Notas', '', plain(notes), ''] : []),
    ...section('Resumo', [`- ${count(events.length, 'linha', 'linhas')}: ${count(errors.length, 'erro', 'erros')}, ${count(net.length, 'requisição', 'requisições')} (${failedRequests.length} com falha), ${rest.length} no console, ${count(agent.length, 'ação', 'ações')} do agente.`]),
    ...section('Erros', errors.map(entry)),
    ...(brief ? [] : [
    ...section('Rede', net.length ? ['| Hora | Método | Endereço | Status | ms | Detalhe |', '| --- | --- | --- | --- | --- | --- |', ...rows, '', ...details] : []),
    ...section('Console', rest.map(entry)),
    ...section('Ações do agente', agent.map(entry))]),
    ...section('Arquivos', files.map(name => `- ${name}`)),
  ].join('\n');
}
