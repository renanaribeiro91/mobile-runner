// @ts-check
import { MAX_PLACES, SNIPPET_CHARS } from './code-search.constants.mjs';

/** @typedef {{ file: string, line: number, text: string }} Hit */
/** @typedef {{ kind: 'path' | 'text', said: string, tries: string[] }} Term */

export const foldText = (/** @type {string} */ text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const escaped = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A piece of a path that changes from one call to the next: a number, an id, a parameter. */
const VARIABLE = /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|:.*|\{.*\}|\$\{.*\})$/i;

/** What to look for, from the most exact to the loosest: a screen text as it is, a route or an endpoint by the pieces that do not change. @param {string} said @returns {Term} */
export function readTerm(said) {
  const clean = said.trim().replace(/^(?:GET|POST|PUT|PATCH|DELETE)\s+/i, '');
  if (/\s/.test(clean) || !/^https?:\/\/|\//i.test(clean)) return { kind: 'text', said, tries: [clean] };
  const pieces = clean.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0].split('/').filter(Boolean);
  const runs = pieces.reduce((/** @type {string[][]} */ all, piece) => { if (VARIABLE.test(piece)) all.push([]); else all[all.length - 1].push(piece); return all; }, [[]]).filter(run => run.length);
  const longest = runs.sort((a, b) => b.length - a.length)[0];
  if (!longest) return { kind: 'text', said, tries: [clean] };
  return { kind: 'path', said, tries: [...new Set([longest.join('/'), longest.slice(-2).join('/'), longest[longest.length - 1]])] };
}

/** The words that identify a text whose middle is filled in by the app ("Pedido 02" is written `Pedido {{ numero }}`): the longest ones, without numbers. */
export const strongWords = (/** @type {string} */ text) => [...new Set(text.split(/[^\p{L}\p{N}_-]+/u).filter(word => word.length > 2 && !/\d/.test(word)))].sort((a, b) => b.length - a.length).slice(0, 3);

/** The pattern that finds a text typed without its accents: every letter that takes one also accepts another character. The caller confirms with `foldText`. */
export const looseAccents = (/** @type {string} */ text) => [...text].map(char => /[aeiouc]/i.test(foldText(char)) ? '..?' : /\s/.test(char) ? '[[:space:]]+' : escaped(char)).join('');

const HTTP_CALL = /\b(?:get|post|put|patch|delete|request|fetch|ajax)\s*(?:<[^>]*>+)?\s*\(/i;
const COMMENT = /^\s*(?:\/\/|\*|\/\*|<!--|#)/;
const extension = (/** @type {string} */ file) => /\.([a-z0-9]+)$/i.exec(file)?.[1].toLowerCase() ?? '';

/** Why this line answers for the term, and how much it does. @param {Hit} hit @param {Term} term @param {string} found */
export function judge(hit, term, found) {
  const kind = extension(hit.file), quoted = new RegExp(`['"\`>]\\s*/?${escaped(found)}/?\\s*['"\`<]`, 'i').test(hit.text);
  let score = quoted ? 20 : 0, why = 'cita o termo';
  if (hit.text.includes(found)) score += 10;
  if (term.kind === 'path' && new RegExp(`\\bpath\\s*:\\s*['"\`]/?[^'"\`]*${escaped(found)}`, 'i').test(hit.text)) { score += 60; why = 'define a rota'; }
  else if (term.kind === 'path' && HTTP_CALL.test(hit.text)) { score += 50; why = 'faz a chamada'; }
  else if (term.kind === 'path' && /routerlink|navigate|href/i.test(hit.text)) { score += 25; why = 'leva até a rota'; }
  else if (['html', 'vue', 'svelte'].includes(kind) || /<[a-z][^>]*>/i.test(hit.text)) { score += 35; why = 'texto da tela'; }
  else if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'kt', 'java', 'swift', 'm'].includes(kind)) { score += 25; why = 'no código'; }
  else if (kind === 'json') { score += 15; why = 'arquivo de dados'; }
  if (['css', 'scss', 'sass', 'less'].includes(kind)) { score -= 20; why = 'estilo'; }
  if (['md', 'txt'].includes(kind)) { score -= 40; why = 'documentação'; }
  if (COMMENT.test(hit.text)) { score -= 40; why = 'comentário'; }
  else if (/^\s*import\b/.test(hit.text)) { score -= 15; why = 'importação'; }
  return { score, why };
}

/** The part of the line around the term, so a long line costs what a short one does. @param {string} text @param {string} found */
export function snippet(text, found) {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= SNIPPET_CHARS) return line;
  const from = Math.max(0, Math.min(line.toLowerCase().indexOf(found.toLowerCase()) - 40, line.length - SNIPPET_CHARS));
  return `${from ? '…' : ''}${line.slice(from, from + SNIPPET_CHARS)}${from + SNIPPET_CHARS < line.length ? '…' : ''}`;
}

/** One place per file, the best first. @template {{ project: string, file: string, line: number, score: number }} T @param {T[]} hits */
export function bestPlaces(hits) {
  /** @type {Map<string, T>} */
  const files = new Map();
  for (const hit of [...hits].sort((a, b) => b.score - a.score || a.file.length - b.file.length || a.line - b.line)) { const key = `${hit.project}\0${hit.file}`; if (!files.has(key)) files.set(key, hit); }
  const all = [...files.values()];
  return { places: all.slice(0, MAX_PLACES), more: Math.max(0, all.length - MAX_PLACES) };
}

/** The key a translation file gives a text ("pedidos.titulo"), which is what the code cites. @param {string} source @param {string} text */
export function translationKey(source, text) {
  const wanted = foldText(text);
  const walk = (/** @type {any} */ node, /** @type {string[]} */ trail) => {
    if (typeof node === 'string') return foldText(node) === wanted ? trail.join('.') : undefined;
    if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) { /** @type {string | undefined} */ const found = walk(value, [...trail, key]); if (found) return found; }
    return undefined;
  };
  try { return walk(JSON.parse(source), []); } catch { return undefined; }
}
