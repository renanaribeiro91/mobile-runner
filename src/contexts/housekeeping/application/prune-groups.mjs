// @ts-check
import path from 'node:path';
import { TERMINAL_STATES, hasEnded, isUncertain } from '../../../shared/domain/sessions/session-states.mjs';
import { sizeOf } from '../../../shared/files/disk-size.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { removeTree } from '../../../shared/files/raw-fs.mjs';
import { listWorkingCopies, removeWorkingCopy } from '../../projects/application/registration/working-copies.mjs';
import { hasUnsavedWork } from '../../source/infrastructure/git/git-sources.mjs';
import { sweepPrevious } from '../../updates/application/updates.mjs';
import { pruneArtifacts } from './prune-artifacts.mjs';
import { pruneDependencies } from './prune-dependencies.mjs';

// Rebuildable per-session outputs; state, receipts, events, artifacts and reports are evidence and stay.
const SESSION_OUTPUTS = ['workspace', 'workspaces', 'tool-home', 'tmp'];
const DAY_MS = 24 * 60 * 60 * 1000;
/** A previous version of the Runner just left may still be closing. */
const JUST_LEFT_MS = 60000;

/** @typedef {{ bytes: number, freed: number, blocked?: string }} GroupResult */
/** @typedef {{ installing: boolean, sessionsPruned: number, dependencyCachesPruned: number, artifactsPruned: number, bytesFreed: number, skippedLive: number, skippedUncertain: number, groups: Record<string, GroupResult>,
 *   kept: { group: string, repositoryId: string, reason: 'LIVE' | 'UNSAVED' }[], failed: { group: string, name: string, code: string }[], blockedBy: any[] }} PruneResult */
/** @typedef {{ root: string, dryRun: boolean, busy: boolean, sessions: any[], result: PruneResult }} Cleaning */

const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0);
const sizesOf = (/** @type {string[]} */ paths) => Promise.all(paths.map(item => sizeOf(item)));
const codeOf = (/** @type {any} */ error) => error?.code ?? 'UNKNOWN';

/**
 * Removes the items of a group one by one: what could not be removed is told with the system's code, and what went of it still counts.
 * @param {Cleaning} cleaning @param {string} id @param {{ name: string, paths: string[], remove: () => Promise<void> }[]} items @param {{ held?: boolean }} [options] `held`: something outside a session uses the group now
 */
async function pruneItems({ dryRun, busy, result }, id, items, { held = false } = {}) {
  const sizes = await Promise.all(items.map(item => sizesOf(item.paths).then(sum)));
  /** @type {GroupResult} */
  const group = result.groups[id] = { bytes: sum(sizes), freed: 0 };
  if (!group.bytes) return;
  if (busy || held) { group.blocked = busy ? 'live-session' : 'in-use'; return; }
  for (const [index, item] of items.entries()) {
    if (!sizes[index]) continue;
    if (dryRun) { group.freed += sizes[index]; continue; }
    try { await item.remove(); group.freed += sizes[index]; }
    catch (error) { group.freed += sizes[index] - sum(await sizesOf(item.paths)); result.failed.push({ group: id, name: item.name, code: codeOf(error) }); }
  }
  result.bytesFreed += group.freed;
}

/** Folders the Runner can rebuild or download again. @param {Cleaning} cleaning @param {string} id @param {string[]} folders @param {{ held?: boolean }} [options] */
export const pruneFolders = (cleaning, id, folders, options) => pruneItems(cleaning, id, folders.map(folder => ({ name: folder, paths: [path.join(cleaning.root, folder)],
  remove: async () => removeTree(await ownedPath(cleaning.root, folder, { existing: true })) })), options);

/** The virtual device the Runner created, outside its data folder. @param {Cleaning} cleaning @param {{ name: string, running?: boolean, paths: string[] }[]} emulators */
export const pruneEmulators = (cleaning, emulators) => pruneItems(cleaning, 'androidEmulator', emulators.map(({ name, paths }) => ({ name, paths, remove: async () => { for (const item of paths) await removeTree(item); } })), { held: emulators.some(avd => avd.running) });

/** The copies of code of the sessions that ended; how much each session had, by id. @param {Cleaning} cleaning */
export async function pruneSessionOutputs({ root, dryRun, sessions, result }) {
  const outputs = { bytes: 0, freed: 0 };
  /** @type {Map<string, number>} */
  const bySession = new Map();
  for (const session of sessions) {
    if (isUncertain(session)) { result.skippedUncertain++; continue; }
    if (!TERMINAL_STATES.has(session.state)) { result.skippedLive++; continue; }
    const sessionRoot = await ownedPath(root, `sessions/${session.id}`, { existing: true });
    let freed = 0;
    for (const name of SESSION_OUTPUTS) {
      const bytes = await sizeOf(path.join(sessionRoot, name));
      if (!bytes) continue;
      if (!dryRun) await removeTree(await ownedPath(sessionRoot, name, { existing: true }));
      freed += bytes; result.bytesFreed += bytes;
    }
    if (!freed) continue;
    outputs.bytes += freed; outputs.freed += freed;
    bySession.set(session.id, freed);
    result.sessionsPruned++;
  }
  result.groups.sessions = outputs;
  return bySession;
}

/** The sessions themselves. `outputs` is what the copies of the same sessions held: a measure must not count them twice. @param {Cleaning} cleaning @param {Map<string, number>} outputs @param {(ids: string[]) => Promise<{ removed: string[] }>} removeRecords */
export async function pruneSessionRecords({ root, dryRun, sessions, result }, outputs, removeRecords) {
  const folder = path.join(root, 'sessions');
  const counted = (/** @type {number} */ bytes, /** @type {number | undefined} */ already = 0) => Math.max(0, bytes - (dryRun ? already : 0));
  const candidates = sessions.filter(session => TERMINAL_STATES.has(session.state) || isUncertain(session));
  const sizes = await Promise.all(candidates.map(async session => counted(await sizeOf(path.join(folder, session.id)), outputs.get(session.id))));
  const freedOf = (/** @type {(session: any) => boolean} */ gone) => sum(candidates.map((session, index) => gone(session) ? sizes[index] : 0));
  const group = result.groups.sessionRecords = { bytes: counted(await sizeOf(folder), sum([...outputs.values()])), freed: freedOf(hasEnded) };
  if (dryRun) return;
  const { removed } = await removeRecords(candidates.map(session => session.id));
  group.freed = freedOf(session => removed.includes(session.id));
  result.bytesFreed += group.freed;
}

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
