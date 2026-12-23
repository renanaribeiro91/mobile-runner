// @ts-check
import path from 'node:path';
import { EFFECT_FILE, MAX_CALLS, MAX_DEPTH, MAX_FILES, ROUTE_LINE } from '../domain/code-path.constants.mjs';
import { handlersNear, httpCalls, methodAt, methodRoute, piecesFor, routeTarget, usedNames } from '../domain/code-path.mjs';
import { readTerm } from '../domain/code-search.mjs';
import { grepCode, hasCode, readCode } from '../infrastructure/code-grep.mjs';

/** @typedef {import('./find-code.mjs').Place} Place */
/** @typedef {{ kind: 'tela' | 'código' | 'chamada' | 'servidor', project: string, file: string, line: number, name?: string }} Step */
/** @typedef {{ place: Place, file: string, only?: string[], trail: Step[], line?: number }} Visit */

const SCRIPT = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
const TEMPLATE = /\.html?$/;
const lineOf = (/** @type {string} */ source, /** @type {number} */ at) => source.slice(0, at).split('\n').length;

/** The files where these names are written, in one reading of each project; the project already being read wins. @param {Place[]} places @param {string[]} names */
async function definitions(places, names) {
  /** @type {Map<string, { place: Place, file: string }>} */
  const found = new Map();
  if (!names.length) return found;
  const pattern = `(class|function|const|let|var)[[:space:]]+(${names.map(name => name.replace(/\$/g, '\\$')).join('|')})([^[:alnum:]_]|$)`;
  for (const place of places) {
    for (const hit of await grepCode(place, ['-e', pattern], { regex: true })) {
      const name = SCRIPT.test(hit.file) ? /(?:class|function|const|let|var)\s+([\w$]+)/.exec(hit.text)?.[1] : undefined;
      if (name && names.includes(name) && !found.has(name) && !/\.d\.[cm]?ts$/.test(hit.file)) found.set(name, { place, file: hit.file });
    }
  }
  return found;
}

/** Where what a screen sends to its store is heard. @param {Place[]} places @param {string[]} actions */
async function listeners(places, actions) {
  if (!actions.length) return [];
  const all = await Promise.all(places.map(async place => (await grepCode(place, actions.flatMap(action => ['-e', action]))).filter(hit => EFFECT_FILE.test(hit.file) && SCRIPT.test(hit.file) && !/^\s*import\b/.test(hit.text)).map(hit => ({ place, ...hit }))));
  return all.flat();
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

/** From a place in the code to the calls it ends in, file by file. @param {Place[]} places @param {Visit} first */
async function callsFrom(places, first) {
  /** @type {{ verb?: string, address?: string, written: string, steps: Step[] }[]} */
  const calls = [];
  /** @type {Step[]} */
  let furthest = first.trail;
  const seen = new Set();
  let visits = [first];
  for (let depth = 0; depth <= MAX_DEPTH && visits.length && calls.length < MAX_CALLS && seen.size < MAX_FILES; depth++) {
    /** @type {Visit[]} */
    const next = [];
    for (const visit of visits) {
      const key = `${visit.place.project}\0${visit.file}\0${visit.only ?? ''}`;
      if (seen.has(key) || seen.size >= MAX_FILES) continue;
      seen.add(key);
      const source = await readCode(visit.place, visit.file);
      if (source === undefined) continue;
      const pieces = visit.line && depth ? [{ from: 0, to: source.length }] : piecesFor(source, visit.only);
      const named = pieces.find(piece => piece.name && visit.only?.includes(piece.name));
      /** @type {Step[]} */
      const trail = [...visit.trail, { kind: 'código', project: visit.place.project, file: visit.file, line: named ? lineOf(source, named.from) : visit.line ?? 1, ...(named?.name ? { name: named.name } : {}) }];
      if (trail.length > furthest.length) furthest = trail;
      for (const { line, ...call } of httpCalls(source, pieces)) calls.push({ ...call, steps: [...trail, { kind: 'chamada', project: visit.place.project, file: visit.file, line }] });
      const { uses, actions } = usedNames(source, pieces);
      const where = [visit.place, ...places.filter(place => place !== visit.place)];
      const defined = await definitions(where, [...uses.keys()]);
      for (const [name, only] of uses) { const found = defined.get(name); if (found && found.file !== visit.file) next.push({ ...found, only, trail }); }
      for (const heard of await listeners(where, actions)) next.push({ place: heard.place, file: heard.file, line: heard.line, trail });
    }
    visits = next;
  }
  return { calls: calls.slice(0, MAX_CALLS), furthest };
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
  const { calls, furthest } = await callsFrom(places, first);
  return { steps: calls.length ? [] : furthest, calls: await Promise.all(calls.map(async call => {
    const server = call.address ? await serverFor(servers, { verb: call.verb, address: call.address }) : undefined;
    return { ...call, steps: [...call.steps, ...(server ? [server] : [])], server: Boolean(server) };
  })) };
}
