// @ts-check
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { TERMINAL_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { holdsCleaning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { sizeOf } from '../../../../shared/files/disk/disk-size.mjs';
import { inside, ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { lstat, readdir, readlink, removeTree, rename, stat } from '../../../../shared/files/content/raw-fs.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../shared/files/locks/toolchain-locks.mjs';
import { listSessions } from '../../../sessions/application/store/session-store.mjs';
import { forgetSharedBytes, sharedBytes, shareIdenticalFiles } from '../../../source/infrastructure/files/share-identical-files.mjs';

/** Dependency cache keys a live session links into (workspace node_modules symlinks into dataDir/deps). */
async function referencedDependencyKeys(root, sessionRoot) {
  const keys = new Set(), deps = path.join(root, 'deps');
  for (const output of ['workspace', 'workspaces']) {
    const pending = [path.join(sessionRoot, output)];
    for (let depth = 0; pending.length && depth < 4; depth++) {
      for (const directory of pending.splice(0)) {
        for (const name of await readdir(directory).catch(() => [])) {
          const entry = path.join(directory, name), stat = await lstat(entry).catch(() => null);
          if (stat?.isSymbolicLink()) {
            const target = path.resolve(directory, await readlink(entry));
            if (inside(deps, target)) keys.add(path.relative(deps, target).split(path.sep)[0]);
          } else if (stat?.isDirectory() && name !== 'node_modules') pending.push(entry);
        }
      }
    }
  }
  return keys;
}

/** The caches no running session uses, that may go now. */
async function unusedCaches(root, depsRoot, { includeDependencies, cutoff }) {
  const sessions = await listSessions(root), referenced = new Set();
  for (const session of sessions) {
    if (TERMINAL_STATES.has(session.state)) continue;
    for (const key of await referencedDependencyKeys(root, await ownedPath(root, `sessions/${session.id}`, { existing: true }))) referenced.add(key);
  }
  // A session still starting may be about to link a cache it has not linked yet: complete caches wait for it.
  const starting = sessions.some(session => ['READY', 'STARTING'].includes(session.state));
  if (starting) includeDependencies = false;
  const chosen = [];
  for (const name of await readdir(depsRoot)) {
    // Interrupted installs (`<key>.tmp-*`) and the failure logs older versions left beside them are always garbage; complete caches only on request or by age, and when unreferenced.
    const interrupted = /\.tmp-|\.log$/.test(name), key = name.split('.')[0];
    if (name.startsWith('.') || referenced.has(key)) continue;
    if (!(interrupted || includeDependencies || !starting && await unusedSince(path.join(depsRoot, name, '.complete'), cutoff))) continue;
    chosen.push({ interrupted, key, target: await ownedPath(depsRoot, name, { existing: true }) });
  }
  return chosen;
}

/** The disk a cache takes: the blocks it shares with another cache are counted there. */
const spaceOf = async target => { const [size, shared] = await Promise.all([sizeOf(target), sharedBytes(target)]); return Math.max(0, size - shared); };

/** The disk all the dependency caches take. @param {string} root */
export async function dependencySpace(root) {
  const depsRoot = path.join(root, 'deps');
  return (await Promise.all((await readdir(depsRoot).catch(() => [])).map(name => spaceOf(path.join(depsRoot, name))))).reduce((total, bytes) => total + bytes, 0);
}

/**
 * Complete caches go only under the same `deps/.lock` an install or a reuse holds while it links, so a cache is
 * never removed from under a session that is taking it. A busy lock skips the whole pass; sessions are read
 * after the lock is held, so one that linked a moment ago is seen. The lock is held only to pick and rename a victim
 * to `<key>.tmp-*`; measuring and deleting, both slow, run after it is released, so a starting session never finds it busy because of them.
 */
export async function pruneDependencies(root, result, { includeDependencies, cutoff, dryRun }) {
  const depsRoot = await ownedPath(root, 'deps', { existing: true }).catch(() => null);
  if (!depsRoot) return;
  let handle;
  const doomed = [];
  let gone = false;
  const count = async targets => {
    // Each cache is measured at once: one by one, a dozen of them took most of a minute.
    for (const bytes of await Promise.all(targets.map(spaceOf))) { result.bytesFreed += bytes; result.dependencyBytes += bytes; result.dependencyCachesPruned++; }
  };
  if (!dryRun) {
    try { handle = await takeToolchainLock(await ownedPath(root, 'deps/.lock')); }
    catch (error) { if (error.code === 'RUNNER_BUSY') return; throw error; }
  }
  try {
    const chosen = await unusedCaches(root, depsRoot, { includeDependencies, cutoff });
    if (dryRun) return await count(chosen.map(({ target }) => target));
    for (const { interrupted, key, target } of chosen) {
      const removed = interrupted ? target : await ownedPath(depsRoot, `${key}.tmp-${randomUUID()}`);
      if (!interrupted) await rename(target, removed);
      doomed.push(removed);
      gone ||= !interrupted;
    }
  } finally { if (handle) await releaseToolchainLock(handle, await ownedPath(root, 'deps/.lock')); }
  await count(doomed);
  for (const target of doomed) await removeTree(target);
  if (gone) await forgetSharedBytes((await readdir(depsRoot)).map(name => path.join(depsRoot, name)));
}

/** The dependency caches of the same project differ by a few packages: what they hold in common is stored once, oldest cache first. @param {string} root */
export async function shareDependencyFiles(root) {
  const depsRoot = path.join(root, 'deps');
  const complete = [];
  for (const name of await readdir(depsRoot).catch(() => [])) {
    if (name.startsWith('.') || /\.(tmp-|log)/.test(name)) continue;
    const marker = await stat(path.join(depsRoot, name, '.complete')).catch(() => null);
    if (marker) complete.push({ directory: path.join(depsRoot, name), at: marker.mtimeMs });
  }
  return shareIdenticalFiles(complete.sort((a, b) => a.at - b.at).map(item => item.directory), { wanted: async () => (await listSessions(root)).some(holdsCleaning) });
}

/** LRU by age: a complete cache is "used" when installed or reused (deps-cache touches its marker). */
async function unusedSince(marker, cutoff) {
  if (cutoff === null) return false;
  const marked = await stat(marker).catch(() => null);
  return Boolean(marked) && marked.mtimeMs < cutoff;
}
