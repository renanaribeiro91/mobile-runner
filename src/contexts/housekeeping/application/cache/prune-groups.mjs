// @ts-check
import path from 'node:path';
import { hasEnded } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { sizeOf } from '../../../../shared/files/disk/disk-size.mjs';
import { listWorkingCopies, removeWorkingCopy } from '../../../projects/application/registration/working-copies.mjs';
import { hasUnsavedWork } from '../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { sweepPrevious } from '../../../updates/application/updates.mjs';
import { pruneArtifacts } from '../artifacts/prune-artifacts.mjs';
import { pruneDependencies } from '../artifacts/prune-dependencies.mjs';
import { JUST_LEFT_MS } from './prune-groups.constants.mjs';
import { DAY_MS } from './cache-prune.constants.mjs';
import { sum, sizesOf, codeOf } from './prune-items.mjs';

/** @typedef {import('./prune-items.mjs').Cleaning} Cleaning */

/** @param {Cleaning} cleaning @param {{ whole: boolean, cutoff: number | null }} options `whole`: the group was asked for, not only what is older than `cutoff` */
export async function pruneDependencyCaches({ root, dryRun, result }, { whole, cutoff }) {
  const pruned = { bytesFreed: 0, dependencyBytes: 0, dependencyCachesPruned: 0 };
  const [bytes] = await Promise.all([dryRun && whole ? sizeOf(path.join(root, 'deps')) : 0, pruneDependencies(root, pruned, { includeDependencies: whole, cutoff, dryRun })]);
  result.bytesFreed += pruned.bytesFreed; result.dependencyCachesPruned = pruned.dependencyCachesPruned;
  if (whole) result.groups.dependencies = { bytes, freed: pruned.dependencyBytes };
}

/** The apps built. While a session runs, one built in the last day may belong to an install in progress: it waits; the session's own app always stays. @param {Cleaning} cleaning @param {{ whole: boolean, cutoff: number | null }} options */
export async function pruneBuiltApps({ root, dryRun, sessions, result }, { whole, cutoff }) {
  const running = new Set(sessions.filter(session => !hasEnded(session)).map(session => session.id));
  const pruned = { bytesFreed: 0, artifactBytes: 0, artifactsPruned: 0 };
  const olderThan = whole ? (running.size ? Date.now() - DAY_MS : null) : cutoff;
  const [bytes] = await Promise.all([dryRun && whole ? sizesOf(['artifacts', 'build-cache'].map(folder => path.join(root, folder))).then(sum) : 0, pruneArtifacts(root, pruned, olderThan, dryRun, running)]);
  result.bytesFreed += pruned.bytesFreed; result.artifactsPruned = pruned.artifactsPruned;
  if (whole) result.groups.artifacts = { bytes, freed: pruned.artifactBytes };
}

/** @param {Cleaning} cleaning */
export async function pruneOldVersions({ root, dryRun, result }) {
  const swept = await sweepPrevious({ root, dryRun, minAgeMs: JUST_LEFT_MS });
  result.groups.oldVersions = { bytes: swept.bytes + swept.leftBytes, freed: swept.bytes };
  result.bytesFreed += swept.bytes;
  result.failed.push(...swept.left.map(item => ({ group: 'oldVersions', ...item })));
}

/** The copies the Runner keeps to work on a project: one a session uses, or with work not saved, stays. @param {Cleaning} cleaning */
export async function pruneWorkingCopies({ root, dryRun, sessions, result }) {
  const id = 'workingCopies';
  const inUse = new Set(sessions.filter(session => !hasEnded(session)).flatMap(session => [session.repositoryId, ...(session.links ?? []).map((/** @type {any} */ link) => link.repositoryId)]));
  const copies = await listWorkingCopies(root), sizes = await sizesOf(copies.map(entry => path.join(root, 'working-copies', entry.id)));
  const group = result.groups[id] = { bytes: sum(sizes), freed: 0 };
  for (const [index, entry] of copies.entries()) {
    const reason = inUse.has(entry.id) ? 'LIVE' : await hasUnsavedWork(entry.workingCopy).catch(() => true) ? 'UNSAVED' : undefined;
    if (reason) { result.kept.push({ group: id, repositoryId: entry.id, reason }); continue; }
    if (dryRun) { group.freed += sizes[index]; continue; }
    try { await removeWorkingCopy(entry.id, root); group.freed += sizes[index]; }
    catch (error) { result.failed.push({ group: id, name: `working-copies/${entry.id}`, code: codeOf(error) }); }
  }
  result.bytesFreed += group.freed;
}
