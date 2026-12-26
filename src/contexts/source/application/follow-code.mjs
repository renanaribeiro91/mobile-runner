// @ts-check
import path from 'node:path';
import { EFFECT_FILE, MAX_CALLS, MAX_DEPTH, MAX_FILES, ROUTE_LINE } from '../domain/search/code-path.constants.mjs';
import { addressOf, namesToFind, usedNames, writtenText } from '../domain/search/code-names.mjs';
import { baseClass, methodAt, piecesFor } from '../domain/search/code-methods.mjs';
import { handlersNear, listenersOf, methodRoute, routeTarget } from '../domain/search/code-path.mjs';
import { httpCalls } from '../domain/search/http-calls.mjs';
import { readTerm } from '../domain/search/code-search.mjs';
import { grepCode, hasCode, readCode } from '../infrastructure/git/search/code-grep.mjs';
import { SCRIPT, TEMPLATE } from './follow-code.constants.mjs';

/** @typedef {import('./find-code.mjs').Place} Place */
/** @typedef {{ kind: 'tela' | 'código' | 'chamada' | 'servidor', project: string, file: string, line: number, name?: string }} Step */
/** @typedef {{ place: Place, file: string, only?: string[], action?: string, trail: Step[], line?: number }} Visit */
/** @typedef {{ verb?: string, address?: string, written: string, steps: Step[] }} Call */

const lineOf = (/** @type {string} */ source, /** @type {number} */ at) => source.slice(0, at).split('\n').length;

/** The files where these names are written, in one reading of each project; the project already being read wins. @param {Place[]} places @param {string[]} names */
async function definitions(places, names) {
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
async function listeners(places, actions) {
  if (!actions.length) return [];
  const all = await Promise.all(places.map(async place => (await grepCode(place, actions.flatMap(action => ['-e', action]))).filter(hit => EFFECT_FILE.test(hit.file) && SCRIPT.test(hit.file)).map(hit => ({ place, ...hit }))));
  const files = new Map(all.flat().flatMap(hit => actions.filter(action => hit.text.includes(action)).map(action => [`${hit.place.project}\0${hit.file}\0${action}`, { place: hit.place, file: hit.file, action }])));
  return [...files.values()];
}

/** What other files give the names of these addresses: one reading of the projects for all of them. @param {Place[]} places @param {{ written: string, source: string }[]} calls */
async function addressTexts(places, calls) {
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
async function firstVisit(place, start, places) {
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
async function readVisit({ place, file, only, action, trail, line }, opening) {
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

/** From a place in the code to the calls it ends in, a level of files at a time: each level costs two readings of the project, whatever it uses. @param {Place[]} places @param {Visit} first */
async function callsFrom(places, first) {
  const calls = [], seen = new Set();
  let furthest = first.trail, visits = [first];
  for (let depth = 0; depth <= MAX_DEPTH && visits.length && calls.length < MAX_CALLS; depth++) {
    const fresh = visits.filter(visit => { const key = `${visit.place.project}\0${visit.file}\0${visit.action ?? visit.only ?? ''}`; if (seen.has(key) || seen.size >= MAX_FILES) return false; seen.add(key); return true; });
    const read = (await Promise.all(fresh.map(visit => readVisit(visit, !depth)))).filter(item => item !== undefined);
    calls.push(...read.flatMap(item => item.calls));
    if (read[0] && read[0].trail.length > furthest.length) furthest = read[0].trail;
    if (calls.length >= MAX_CALLS) break;
    const [defined, heard] = await Promise.all([definitions(places, [...new Set(read.flatMap(item => [...item.uses.keys()]))]), listeners(places, [...new Set(read.flatMap(item => item.actions))])]);
    visits = read.flatMap(item => [
      ...[...item.uses].flatMap(([name, only]) => { const found = defined.get(name); return found && found.file !== item.file ? [{ ...found, only, trail: item.trail }] : []; }),
      ...heard.filter(at => item.actions.includes(at.action)).map(at => ({ ...at, trail: item.trail })),
    ]);
  }
  const shown = calls.slice(0, MAX_CALLS), texts = await addressTexts(places, shown);
  return { furthest, calls: shown.map(({ line: _line, source, ...call }) => { const address = addressOf(call.written, source, texts); return /** @type {Call} */ ({ ...call, written: call.written.slice(0, 80), ...(address ? { address } : {}) }); }) };
}

/** The place, among the projects given, that answers for an address. @param {Place[]} servers @param {{ verb?: string, address: string }} call @returns {Promise<Step | undefined>} */
export async function serverFor(servers, call) {
  const { kind, tries } = readTerm(call.address);
  if (kind !== 'path') return undefined;
  const last = tries[tries.length - 1], regex = last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** @type {{ step: Step, points: number }[]} */
  const found = [];
  for (let at = 0; at < servers.length; at += 6) await Promise.all(servers.slice(at, at + 6).map(async place => {
    const hits = await grepCode(place, ['-e', ROUTE_LINE, '--and', '-e', `['"\`/]${regex}['"\`/]`], { regex: true, timeout: 5000 }).catch(() => []);
    for (const hit of hits.slice(0, 20)) {
      const literal = /['"`]([^'"`]*)['"`]/.exec(hit.text)?.[1] ?? '';
      const matched = tries.findIndex(wanted => literal.replace(/^\/|\/$/g, '').includes(wanted));
      if (matched < 0) continue;
      const verb = /(get|post|put|patch|delete)(?:mapping)?\s*[(\]]/i.exec(hit.text)?.[1]?.toUpperCase();
      if (verb && call.verb && verb !== call.verb) continue;
      const method = verb ? undefined : methodRoute(await readCode(place, hit.file) ?? '', call, literal);
      found.push({ step: { kind: 'servidor', project: place.project, file: hit.file, line: method ?? hit.line }, points: (tries.length - matched) * 10 + (verb || method ? 5 : 0) });
    }
  }));
  return found.sort((a, b) => b.points - a.points)[0]?.step;
}

/**
 * The way from a place the search found to the server that answers: screen, code, service, call and, when its code is on this machine, the server. What was not found is told, never supposed.
 * @param {{ start: { project: string, file: string, line: number, why?: string }, places: Place[], servers: Place[] }} request
 */
export async function followCode({ start, places, servers }) {
  const place = places.find(item => item.project === start.project);
  const first = place && await firstVisit(place, start, places);
  if (!first) return { calls: [], steps: [] };
  const { calls, furthest } = await callsFrom([place, ...places.filter(item => item !== place)], first);
  return { steps: calls.length ? [] : furthest, calls: await Promise.all(calls.map(async call => {
    const server = call.address ? await serverFor(servers, { verb: call.verb, address: call.address }) : undefined;
    return { ...call, steps: [...call.steps, ...(server ? [server] : [])], server: Boolean(server) };
  })) };
}
