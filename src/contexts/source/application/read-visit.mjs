// @ts-check
import path from 'node:path';
import { EFFECT_FILE } from '../domain/search/code-path.constants.mjs';
import { namesToFind, usedNames, writtenText } from '../domain/search/code-names.mjs';
import { baseClass, methodAt, piecesFor } from '../domain/search/code-methods.mjs';
import { handlersNear, listenersOf, routeTarget } from '../domain/search/code-path.mjs';
import { httpCalls } from '../domain/search/http-calls.mjs';
import { grepCode, hasCode, readCode } from '../infrastructure/git/search/code-grep.mjs';
import { SCRIPT, TEMPLATE } from './read-visit.constants.mjs';

/** @typedef {import('./find-code.mjs').Place} Place */
/** @typedef {{ kind: 'tela' | 'código' | 'chamada' | 'servidor', project: string, file: string, line: number, name?: string }} Step */
/** @typedef {{ place: Place, file: string, only?: string[], action?: string, trail: Step[], line?: number }} Visit */
/** @typedef {{ verb?: string, address?: string, written: string, steps: Step[] }} Call */

const lineOf = (/** @type {string} */ source, /** @type {number} */ at) => source.slice(0, at).split('\n').length;

/** The files where these names are written, in one reading of each project; the project already being read wins. @param {Place[]} places @param {string[]} names */
export async function definitions(places, names) {
  /** @type {Map<string, { place: Place, file: string }>} */
  const found = new Map();
  if (!names.length) return found;
  const pattern = `(class|function|const|let|var|enum)[[:space:]]+(${names.map(name => name.replace(/\$/g, '\\$')).join('|')})([^[:alnum:]_]|$)`;
  const all = await Promise.all(places.map(place => grepCode(place, ['-e', pattern], { regex: true })));
  for (const [at, hits] of all.entries()) for (const hit of hits) {
    const name = SCRIPT.test(hit.file) ? /(?:class|function|const|let|var|enum)\s+([\w$]+)/.exec(hit.text)?.[1] : undefined;
    // A `const` inside a method has the same name as many others: only what starts the line, exported or not, is what another file brings.
    if (name && names.includes(name) && !found.has(name) && /^(?:export|class|abstract|function|const|let|var|enum|async)\b/.test(hit.text) && !/\.d\.[cm]?ts$/.test(hit.file)) found.set(name, { place: places[at], file: hit.file });
  }
  return found;
}

/** The files that may hear what a screen sends to its store, by action. @param {Place[]} places @param {string[]} actions */
export async function listeners(places, actions) {
  if (!actions.length) return [];
  const all = await Promise.all(places.map(async place => (await grepCode(place, actions.flatMap(action => ['-e', action]))).filter(hit => EFFECT_FILE.test(hit.file) && SCRIPT.test(hit.file)).map(hit => ({ place, ...hit }))));
  const files = new Map(all.flat().flatMap(hit => actions.filter(action => hit.text.includes(action)).map(action => [`${hit.place.project}\0${hit.file}\0${action}`, { place: hit.place, file: hit.file, action }])));
  return [...files.values()];
}

/** What other files give the names of these addresses: one reading of the projects for all of them. @param {Place[]} places @param {{ written: string, source: string }[]} calls */
export async function addressTexts(places, calls) {
  const chains = [...new Set(calls.flatMap(call => namesToFind(call.written, call.source)))];
  const defined = await definitions(places, [...new Set(chains.map(chain => chain.split(/\??\./)[0]))]);
  /** @type {Map<string, string>} */
  const texts = new Map();
  await Promise.all(chains.map(async chain => {
    const at = defined.get(chain.split(/\??\./)[0]), source = at && await readCode(at.place, at.file);
    const text = source && writtenText(source, chain);
    if (text) texts.set(chain, text);
  }));
  return texts;
}

/** The first file to read for a place the search found, and what of it. @param {Place} place @param {{ file: string, line: number, why?: string }} start @param {Place[]} places @returns {Promise<Visit | undefined>} */
export async function firstVisit(place, start, places) {
  const source = await readCode(place, start.file);
  if (source === undefined) return undefined;
  if (TEMPLATE.test(start.file)) {
    const file = (await Promise.all(['.ts', '.js', '.component.ts'].map(async end => { const beside = start.file.replace(TEMPLATE, end); return await hasCode(place, beside) ? beside : ''; }))).find(Boolean);
    /** @type {Step[]} */
    const trail = [{ kind: 'tela', project: place.project, file: start.file, line: start.line }];
    return file ? { place, file, only: handlersNear(source, start.line), trail } : undefined;
  }
  if (!SCRIPT.test(start.file)) return undefined;
  if (start.why === 'define a rota') {
    const target = routeTarget(source, start.line);
    if (target?.component) { const found = (await definitions([place, ...places], [target.component])).get(target.component); if (found) return { ...found, trail: [] }; }
    if (target?.file) {
      const base = path.posix.join(path.posix.dirname(start.file), target.file);
      for (const end of ['', '.ts', '.tsx', '.js', '.jsx', '.vue', '/index.ts', '/index.tsx', '/index.js']) if (SCRIPT.test(base + end) && await hasCode(place, base + end)) return { place, file: base + end, trail: [] };
    }
    return undefined;
  }
  const inside = methodAt(source, start.line), used = handlersNear(source, start.line);
  return { place, file: start.file, only: used.length ? used : inside ? [inside] : undefined, trail: [], line: start.line };
}

/** What a file of the path says: its step, its calls and what it uses. Nothing when what was asked of it is not there. @param {Visit} visit @param {boolean} opening the first file, read whole when its handler is not found */
export async function readVisit({ place, file, only, action, trail, line }, opening) {
  const source = await readCode(place, file);
  if (source === undefined) return undefined;
  let pieces = action ? listenersOf(source, action) : piecesFor(source, only);
  const base = !pieces.length && !action ? baseClass(source) : undefined;
  if (!pieces.length && !base) { if (!opening) return undefined; pieces = piecesFor(source, undefined); }
  const named = pieces.find(piece => piece.name && only?.includes(piece.name)) ?? pieces[0];
  /** @type {Step[]} */
  const steps = [...trail, { kind: 'código', project: place.project, file, line: named?.from ? lineOf(source, named.from) : line ?? 1, ...(named?.name ? { name: named.name } : {}) }];
  const { uses, actions } = usedNames(source, pieces);
  if (base) uses.set(base, only ?? []);
  return { file, source, uses, actions, trail: steps, calls: httpCalls(source, pieces).map(call => ({ ...call, source, steps: [...steps, { kind: /** @type {const} */ ('chamada'), project: place.project, file, line: call.line }] })) };
}
