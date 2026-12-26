// @ts-check
import { ROUTE_LINE } from '../domain/search/code-path.constants.mjs';
import { methodRoute } from '../domain/search/code-path.mjs';
import { readTerm } from '../domain/search/code-search.mjs';
import { grepCode, readCode } from '../infrastructure/git/search/code-grep.mjs';

/** @typedef {import('./find-code.mjs').Place} Place */
/** @typedef {import('./read-visit.mjs').Step} Step */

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
