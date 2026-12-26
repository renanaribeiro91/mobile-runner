// @ts-check
import { MAX_CALLS, MAX_DEPTH, MAX_FILES } from '../domain/search/code-path.constants.mjs';
import { addressOf } from '../domain/search/code-names.mjs';
import { definitions, listeners, addressTexts, firstVisit, readVisit } from './read-visit.mjs';
import { serverFor } from './server-for.mjs';

/** @typedef {import('./find-code.mjs').Place} Place */
/** @typedef {import('./read-visit.mjs').Visit} Visit */
/** @typedef {import('./read-visit.mjs').Call} Call */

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
