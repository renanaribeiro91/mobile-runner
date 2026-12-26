// @ts-check
import path from 'node:path';
import { sizeOf } from '../../../../shared/files/disk/disk-size.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';

/** @typedef {{ bytes: number, freed: number, blocked?: string }} GroupResult */
/** @typedef {{ installing: boolean, sessionsPruned: number, dependencyCachesPruned: number, artifactsPruned: number, bytesFreed: number, skippedLive: number, skippedUncertain: number, groups: Record<string, GroupResult>,
 *   kept: { group: string, repositoryId: string, reason: 'LIVE' | 'UNSAVED' }[], failed: { group: string, name: string, code: string }[], blockedBy: any[] }} PruneResult */
/** @typedef {{ root: string, dryRun: boolean, busy: boolean, sessions: any[], result: PruneResult }} Cleaning */

export const sum = (/** @type {number[]} */ values) => values.reduce((total, value) => total + value, 0);
export const sizesOf = (/** @type {string[]} */ paths) => Promise.all(paths.map(item => sizeOf(item)));
export const codeOf = (/** @type {any} */ error) => error?.code ?? 'UNKNOWN';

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
