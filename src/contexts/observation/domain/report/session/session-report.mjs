// @ts-check
import { checksTable, resultText } from '../checks/checks.mjs';
import { count, fence, indent } from '../markdown/markdown-blocks.mjs';
import { hasEnded, stateLabel } from '../../../../../shared/domain/sessions/states/session-states.mjs';
import { FAILED, PLATFORM_NAMES } from './session-report.constants.mjs';
import { plain, dateTime, clock, parseHttp, jsonValue, argsAsJson, detailAsText } from './report-values.mjs';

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

const cell = (/** @type {string} */ text) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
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
 *   notes?: string, checks?: ReturnType<typeof import('../checks/checks.mjs').checksOf>, files?: string[], brief?: boolean, generatedAt: string }} input
 */
export function sessionReport({ title, facts, events, requests = {}, requestLink, notes, checks, files = [], brief = false, generatedAt }) {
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
    ...(checks ? [`**${resultText(checks)}**`, '', ...checksTable(checks), '', '## Onde foi testado', ''] : []),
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
