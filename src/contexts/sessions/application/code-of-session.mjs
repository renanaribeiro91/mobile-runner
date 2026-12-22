// @ts-check
import { findRepository, forSourceMode, listRepositories } from '../../projects/application/catalog.mjs';
import { findCode } from '../../source/application/find-code.mjs';
import { readSession } from './session.mjs';

/**
 * Searches the code a session really runs (the folder, or the commit of a Branch session) and the projects linked to it, then the other registered projects.
 * Without a session, the folder of the project named; without either, every registered project.
 * @param {{ sessionId?: string, repositoryId?: string, terms: string[] }} request @param {{ root: string }} options
 */
export async function findCodeFor({ sessionId, repositoryId, terms }, { root }) {
  const state = sessionId ? (await readSession(root, sessionId)).state : undefined;
  const main = state?.repositoryId ?? repositoryId;
  if (main) await findRepository(root, main);
  const registered = (await listRepositories(root, { withBroken: true })).filter(item => !item.problem);
  const near = new Set([main, ...(state?.links ?? []).map((/** @type {any} */ link) => link.repositoryId)].filter(Boolean));
  const placeOf = (/** @type {any} */ item) => state?.sourceMode === 'ref' && item.id === main ? { project: item.id, root: item.checkoutPath, sha: state.commitSha } : { project: item.id, root: forSourceMode(item, 'local').checkoutPath };
  const places = registered.filter(item => near.has(item.id)).sort((a, b) => Number(b.id === main) - Number(a.id === main)).map(placeOf);
  const rest = registered.filter(item => !near.has(item.id)).map(placeOf);
  return near.size ? findCode({ terms, places, others: rest }) : findCode({ terms, places: rest });
}
