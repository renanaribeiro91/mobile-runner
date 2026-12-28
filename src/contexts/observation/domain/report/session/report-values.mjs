// @ts-check
import { ANSI, JSON_TEXT_MAX, HTTP } from './session-report.constants.mjs';

// The one Markdown a session leaves in a file: Salvar logs and the evidence folder both come from here. Nothing is masked or cut.

// Tried only where a word starts: from every position, a long line without spaces (JSON, tokens) costs quadratic time.
export const tidy = (/** @type {string} */ message) => message.replace(/(?<!\S)(?:\S*\/)?deps\/[0-9a-f]{64}\/node_modules\//g, 'node_modules/');
export const plain = (/** @type {string} */ message) => tidy(message).replace(ANSI, '').replace(/\r\n?/g, '\n');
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
