// @ts-check
import { findRepository, forSourceMode, listRepositories } from '../../../projects/application/registration/catalog.mjs';
import { findCode } from '../../../source/application/find-code.mjs';
import { followCode } from '../../../source/application/follow-code.mjs';
import { MAX_NEIGHBOURS } from '../../../source/domain/search/code-path.constants.mjs';
import { hasGit, neighbourProjects } from '../../../source/infrastructure/git/search/code-grep.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import path from 'node:path';
import { readSession } from '../store/session-store.mjs';

/**
 * Where to search, the code that runs first: each project a session runs is read as it runs it (the folder, or the commit of a branch); the others, in their folders.
 * @param {any[]} registered @param {{ repositoryId: string, sourceMode?: string, commitSha?: string }[]} running the main project first, then the linked ones
 */
export function searchPlaces(registered, running) {
  const place = (/** @type {any} */ item, /** @type {any} */ run) => run?.sourceMode === 'ref' && run.commitSha ? { project: item.id, root: item.checkoutPath, sha: run.commitSha } : { project: item.id, root: forSourceMode(item, 'local').checkoutPath };
  const byId = new Map(registered.map(item => [item.id, item]));
  return {
    places: running.filter(run => byId.has(run.repositoryId)).map(run => place(byId.get(run.repositoryId), run)),
    others: registered.filter(item => !running.some(run => run.repositoryId === item.id)).map(item => place(item, undefined)),
  };
}

/** What a session runs: its project and, for each linked one, the session that serves it. @param {string} root @param {string} sessionId */
async function runningIn(root, sessionId) {
  const { state } = await readSession(root, sessionId);
  const linked = await Promise.all((state.links ?? []).map(async (/** @type {any} */ link) => link.sessionId ? (await readSession(root, link.sessionId).catch(() => undefined))?.state ?? link : link));
  return [state, ...linked];
}

/**
 * Searches what a session runs and then the other registered projects; without a session, the project named; without either, all of them.
 * With `follow`, each term also comes with the way from its best place to the server that answers it; `server` is the folder of the server's code, when the person says where it is.
 * @param {{ sessionId?: string, repositoryId?: string, terms: string[], follow?: boolean, server?: string }} request @param {{ root: string }} options
 */
export async function findCodeFor({ sessionId, repositoryId, terms, follow, server }, { root }) {
  if (server !== undefined) requireCondition(path.isAbsolute(server) && await hasGit(server), 'CODE_SERVER_FOLDER');
  if (repositoryId) await findRepository(root, repositoryId);
  const running = sessionId ? await runningIn(root, sessionId) : repositoryId ? [{ repositoryId }] : [];
  const registered = (await listRepositories(root, { withBroken: true })).filter(item => !item.problem);
  const { places, others } = searchPlaces(registered, running);
  const found = places.length ? await findCode({ terms, places, others }) : await findCode({ terms, places: others });
  return follow || server ? { ...found, ...await followEach(found, [...places, ...others], server) } : found;
}

/** @param {Awaited<ReturnType<typeof findCode>>} found @param {import('../../../source/application/find-code.mjs').Place[]} known @param {string | undefined} server */
async function followEach(found, known, server) {
  const named = (/** @type {string} */ folder) => ({ project: path.basename(folder), root: folder });
  const roots = new Set(known.map(place => place.root)), first = known.find(place => place.project === found.projects[0]?.project);
  const servers = server ? [named(server)] : [...known, ...(first ? await neighbourProjects(first.root, MAX_NEIGHBOURS) : []).filter(folder => !roots.has(folder)).map(named)];
  const results = [];
  // One term at a time: each one reads several projects at once by itself.
  for (const result of found.results) {
    const start = result.places.find(place => !place.partial);
    results.push(start ? { ...result, path: await followCode({ start, places: known, servers }) } : result);
  }
  const used = new Set(results.flatMap(result => 'path' in result ? result.path.calls.flatMap(call => call.steps.map(step => step.project)) : []));
  const all = [...found.projects, ...known.filter(place => !found.projects.includes(place)), ...servers.filter(place => !known.includes(place))];
  return { results, projects: all.filter(place => found.projects.includes(place) || used.has(place.project)) };
}
