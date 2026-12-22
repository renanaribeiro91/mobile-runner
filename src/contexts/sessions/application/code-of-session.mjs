// @ts-check
import { findRepository, forSourceMode, listRepositories } from '../../projects/application/catalog.mjs';
import { findCode } from '../../source/application/find-code.mjs';
import { readSession } from './session.mjs';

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
 * @param {{ sessionId?: string, repositoryId?: string, terms: string[] }} request @param {{ root: string }} options
 */
export async function findCodeFor({ sessionId, repositoryId, terms }, { root }) {
  if (repositoryId) await findRepository(root, repositoryId);
  const running = sessionId ? await runningIn(root, sessionId) : repositoryId ? [{ repositoryId }] : [];
  const registered = (await listRepositories(root, { withBroken: true })).filter(item => !item.problem);
  const { places, others } = searchPlaces(registered, running);
  return places.length ? findCode({ terms, places, others }) : findCode({ terms, places: others });
}
