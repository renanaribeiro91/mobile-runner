// @ts-check
import { tidy } from '../../../contexts/observation/domain/report/session/report-values.mjs';
import { bytesText } from '../../../shared/domain/values/size/bytes.mjs';
import { compact, string } from '../server/kit/tool-kit.mjs';
import { APP_FILE, SOURCE_UNMAPPED, LOGS_CHARS, LOG_LINE_CHARS, LOG_DETAIL_CHARS } from './log-text.constants.mjs';

/** The place in the code the person wrote when the app serves a source map for the file; otherwise the position in the served file. @param {any} frame */
const frameAt = frame => frame.source ? `${tidy(frame.source.file)}:${frame.source.line}:${frame.source.column}` : `${frame.url}:${frame.line}:${frame.column}`;
const hasStack = (/** @type {any} */ event) => event.detail?.stack?.length > 0;
const mapped = (/** @type {any} */ event) => event.detail?.stack?.some((/** @type {any} */ frame) => frame.source);
/** One line when stacks came without a mapped origin, so the agent knows to search instead of trusting bundle positions. @param {any[]} events */
export const unmappedNote = events => events.some(hasStack) && !events.some(mapped) ? `\n${SOURCE_UNMAPPED}` : '';
const inLibrary = (/** @type {any} */ frame) => (frame.source?.file ?? frame.url ?? '').includes('node_modules/');
/** The places that lead to the person's code: the frames of the libraries are counted, not listed, and only when there is nothing else the first one stands for them. @param {any[]} frames */
function ownPlaces(frames) {
  const own = frames.filter(frame => !inLibrary(frame)), shown = own.length ? own : frames.slice(0, 1), hidden = frames.length - shown.length;
  return [...shown.map(frame => `${frame.function || '(anônima)'} (${frameAt(frame)})`), ...(hidden ? [`(mais ${hidden} de bibliotecas)`] : [])];
}
// Like DevTools: where the line came from; the stack for errors, whole when the objects are asked for (the session keeps it whole).
/** @param {any} detail @param {{ whole: boolean, all: boolean }} options */
const originLines = (detail, { whole, all }) => (detail?.stack?.length ? all ? detail.stack.map((/** @type {any} */ frame) => `${frame.function || '(anônima)'} (${frameAt(frame)})`) : whole ? ownPlaces(detail.stack) : [`${detail.stack[0].function || '(anônima)'} (${frameAt(detail.stack[0])})`] : detail?.url ? [`${detail.url}:${detail.line ?? ''}`] : []).map((/** @type {string} */ item) => `\n    em ${item}`).join('');
/** An error's text often repeats its own stack, in positions of the served file. @param {any} event @param {boolean} full */
const messageOf = (event, full) => full || !hasStack(event) ? event.message : event.message.split('\n').filter((/** @type {string} */ line) => !/^\s+at /.test(line)).join('\n');
/** A value the page logged, as plain JSON: the collector's tagged nodes become objects, arrays and text for what has no JSON form. @param {any} node @returns {any} */
const plainValue = node => node === null || typeof node !== 'object' ? node : '$' in node ? node.$ : '$a' in node ? node.p.map(plainValue) : Object.fromEntries(node.p.map((/** @type {[string, any]} */ [key, value]) => [key, plainValue(value)]));
/** @param {any} detail */
const requestMark = detail => detail?.host ? ` · ${detail.host}${detail.size ? ` · ${bytesText(detail.size)}` : ''}` : '';
/** With `full`, the objects the page logged come whole under the line. @param {any} event @param {boolean} [full] */
/** A string that holds JSON is the JSON itself. @param {any} value */
const withJsonParsed = value => typeof value === 'string' ? (/^\s*[{[]/.test(value) ? (() => { try { return JSON.parse(value); } catch { return value; } })() : value)
  : Array.isArray(value) ? value.map(withJsonParsed) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withJsonParsed(item)])) : value;
/** One logged object: on the line when it is short, else indented one level per nesting under the line. @param {any} value */
const objectText = value => {
  const shown = withJsonParsed(value);
  if (typeof shown === 'string') return shown;
  const compact = JSON.stringify(shown) ?? String(shown);
  return compact.length <= 100 ? compact : JSON.stringify(shown, null, 2).replace(/\n/g, '\n    ');
};
/** A console line inside groups starts with their titles; the line that opens a group says so. @param {any} detail */
const groupMark = detail => detail?.group ? (detail.group.start ? '[grupo] ' : `[${detail.group.path.join(' › ')}] `) : '';
export const logLine = (event, full = false) => `${event.id} ${new Date(event.ts).toISOString().slice(11, 19)} ${event.channel} ${event.severity} ${groupMark(event.detail)}${messageOf(event, full)}${event.channel === 'http' ? requestMark(event.detail) : ''}${originLines(event.detail, { whole: ['error', 'fatal'].includes(event.severity), all: full })}`
  + (full && event.detail?.args?.length ? event.detail.args.map((/** @type {any} */ node, at) => `\n    objeto ${at + 1}: ${objectText(plainValue(node))}`).join('') : '');
/** @param {Record<string, string>} headers */
const headerLines = headers => Object.entries(headers ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n') || '(nenhum)';
/** @param {any} body */
const bodyText = body => body.kind === 'empty' ? '(vazio)' : body.kind === 'unavailable' ? `(conteúdo não disponível: o aparelho informou ${bytesText(body.announced ?? 0)} e não entregou o conteúdo)` : body.kind === 'binary' ? `${body.contentType ?? 'binário'} · ${bytesText(body.size)} · arquivo: ${body.path}` : body.text;
/** @param {any} detail */
export const requestText = detail => [`${detail.method} ${detail.url}`, detail.failed ? `Falhou${detail.errorText ? `: ${detail.errorText}` : ''}` : `Status: ${detail.status ?? 'sem resposta'}`,
  detail.durationMs === undefined ? '' : `Duração: ${Math.round(detail.durationMs)} ms`,
  ...(detail.initiator?.length ? ['Chamada por:', ...ownPlaces(detail.initiator).map(place => `  ${place}`), ...(detail.initiator.some((/** @type {any} */ frame) => frame.source) ? [] : [`  ${SOURCE_UNMAPPED}`])] : []), detail.bodiesNotStored ? `Corpos não guardados (${detail.bodiesNotStored}).` : '',
  '', 'Cabeçalhos da requisição', headerLines(detail.requestHeaders), '', 'Enviado', bodyText(detail.request),
  '', 'Cabeçalhos da resposta', headerLines(detail.responseHeaders), '', 'Resposta', bodyText(detail.response)].filter((line, index, all) => line !== '' || all[index - 1] !== '').join('\n');
/** A file of the app itself that loaded well: dozens on each page opened, and none says what happened. @param {any} event */
const isAppFile = event => event.channel === 'http' && APP_FILE.test(event.message);
/**
 * What an agent reads when it did not ask for the requests: the files of the app that loaded well are counted, not listed.
 * @param {any[]} events @param {{ full: boolean, forward: boolean }} options
 */
export function briefLogsText(events, options) {
  const told = events.filter(event => !isAppFile(event)), files = events.length - told.length;
  if (!files) return logsText(events, options);
  const note = `(${files} ${files === 1 ? 'arquivo do app carregou' : 'arquivos do app carregaram'} sem erro; para listar, channel: ["http"])`;
  return told.length ? `${logsText(told, options)}\n${note}` : `${note}\nÚltimo id: ${events[events.length - 1].id}`;
}
/**
 * The events within what an agent can read at once: a huge line is cut and a long answer stops, always with the id that brings the rest. One event asked for alone comes whole.
 * @param {any[]} events @param {{ full: boolean, forward: boolean }} options `forward` reads on from a mark, so what is left out is the newest; otherwise the oldest
 */
export function logsText(events, { full, forward }) {
  if (!events.length) return 'Sem eventos.';
  const alone = events.length === 1, each = full ? LOG_DETAIL_CHARS : LOG_LINE_CHARS;
  const lines = events.map(event => { const line = logLine(event, full); return alone || line.length <= each ? line : `${line.slice(0, each)}… (+${line.length - each} caracteres; inteiro com until: "${event.id}", limit: 1${full ? '' : ', detail: true'})`; });
  let used = 0;
  const fits = (/** @type {string} */ line) => alone || (used += line.length + 1) <= LOGS_CHARS;
  const cut = (forward ? lines : [...lines].reverse()).findIndex(line => !fits(line));
  const kept = cut < 0 ? lines.length : cut;
  const shown = forward ? events.slice(0, kept) : events.slice(events.length - kept);
  const text = (forward ? lines.slice(0, kept) : lines.slice(lines.length - kept)).join('\n');
  const left = events.length - kept;
  return `${left && !forward ? `(${left} mais antigos ficaram fora para a resposta caber; leia-os com until: "${events[left - 1].id}")\n` : ''}${text}${unmappedNote(shown)}\nÚltimo id: ${shown[shown.length - 1].id}${left && forward ? ` (faltam ${left}: continue com since)` : ''}`;
}
export const logFilters = {
  channel: { type: 'array', items: { enum: ['runner', 'build', 'console', 'http', 'android', 'ios', 'activity'] }, description: 'Origens a mostrar (padrão: todas). console é o console do app; http são as requisições; activity é o que o agente e a pessoa fizeram na tela.' },
  severity: { enum: ['trace', 'debug', 'info', 'warn', 'error', 'fatal'], description: 'Nível mínimo (padrão: debug). O que as bibliotecas do sistema dizem dentro do app (WebKit, Security, framework do Android) fica em trace: guardado, e só vem com severity trace.' }, search: string('Texto a procurar na mensagem. "carregou" acha as vezes que o app carregou uma página.'),
  since: string('Horário ISO ou id do último evento já lido. Só os eventos depois dele.'), until: string('Horário ISO ou id de um evento. Só os eventos até ele (inclusive). Com since, delimita um período para comparar dois momentos.'),
  method: { enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'OTHER'], description: 'Só requisições com este método (OTHER: os demais).' }, host: string('Só requisições cujo servidor contém este texto (ex.: "api.").'),
  statusMin: { type: 'integer', minimum: 100, maximum: 599, description: 'Só requisições com status a partir deste.' }, statusMax: { type: 'integer', minimum: 100, maximum: 599, description: 'Só requisições com status até este.' },
  failed: { type: 'boolean', description: 'true: só requisições que falharam sem resposta; false: só as que responderam. Os filtros de requisição (method, host, status, failed) deixam de fora tudo que não é requisição.' } };
/** @param {any} args */
export const filterPayload = args => compact({ ...(args.channel?.length ? { channels: args.channel } : {}), minSeverity: args.severity ?? 'debug', search: args.search, since: args.since, until: args.until,
  method: args.method, host: args.host, statusMin: args.statusMin, statusMax: args.statusMax, failed: args.failed });
