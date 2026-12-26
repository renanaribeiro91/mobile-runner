// @ts-check
import path from 'node:path';
import { holdsCleaning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { sizeOf } from '../../../../shared/files/disk/disk-size.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { lstat, readdir, removeTree, stat } from '../../../../shared/files/content/raw-fs.mjs';
import { sweepToolchainLeftovers } from '../../../../shared/files/locks/toolchain-locks.mjs';
import { listRegisteredIds, listWorkingCopies } from '../../../projects/application/registration/working-copies.mjs';
import { listSessions } from '../../../sessions/application/store/session-store.mjs';
import { hasUnsavedWork } from '../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { pruneCache } from './cache-prune.mjs';
import { pruneDependencies, shareDependencyFiles } from '../artifacts/prune-dependencies.mjs';
import { STRAY_AGE_MS } from './auto-clean.constants.mjs';

let cleaning = null;

/**
 * What the Runner looks after on its own: copies of stopped sessions, older apps, update leftovers and folders nobody owns any more. Never touches a running session
 * (app binaries of a running session stay) and never fails the caller: what could not be cleaned is reported to `onFailure` and retried next time.
 * @param {{ root?: string, onFailure?: (error: any) => void }} [options]
 */
export function autoClean({ root = dataDir, onFailure = error => process.stderr.write(`Limpeza automática: ${error?.code ?? error?.message ?? error}\n`) } = {}) {
  cleaning ??= (async () => {
    await sweepToolchainLeftovers(path.join(root, 'toolchains')).catch(() => []);
    const holding = (await listSessions(root)).filter(holdsCleaning);
    const idle = holding.length === 0;
    if (idle) await sweepStray(root).catch(onFailure);
    await sweepOrphanMirrors(root, new Set(holding.map(session => session.repositoryId))).catch(onFailure);
    const result = await pruneCache({ root, groups: ['sessions', 'artifacts', 'oldVersions'] });
    for (const item of result.failed) onFailure(Object.assign(new Error(item.name), { code: item.code }));
    if (idle) {
      // Only garbage (interrupted installs and old failure logs): every complete dependency cache stays, since it speeds the next run.
      await pruneDependencies(root, { bytesFreed: 0, dependencyBytes: 0, dependencyCachesPruned: 0 }, { includeDependencies: false, cutoff: null, dryRun: false }).catch(onFailure);
      await shareDependencyFiles(root).catch(onFailure);
    }
  })().catch(onFailure).finally(() => { cleaning = null; });
  return cleaning;
}

/**
 * What nobody owns any more, swept only with no session running: Live Reload copies of projects no longer registered and temporary folders an interrupted run left in `tmp`.
 * Without a readable catalog no copy is judged stray, and a copy with the person's changes (or one git cannot read, like a clone still being made) always stays.
 */
async function sweepStray(root) {
  const catalogFound = await stat(path.join(root, 'catalog.json')).then(() => true, () => false);
  const owned = catalogFound ? new Set((await listWorkingCopies(root)).map(entry => entry.id)) : null;
  const candidates = [
    ...(owned ? await readdir(path.join(root, 'working-copies')).catch(() => []) : []).filter(name => !name.startsWith('.') && !owned?.has(name)).map(name => `working-copies/${name}`),
    ...(await readdir(path.join(root, 'tmp')).catch(() => [])).map(name => `tmp/${name}`)];
  for (const entry of candidates) {
    const found = await lstat(path.join(root, entry)).catch(() => null);
    if (!found || Date.now() - found.mtimeMs < STRAY_AGE_MS) continue;
    if (entry.startsWith('working-copies/') && await hasUnsavedWork(path.join(root, entry)).catch(() => true)) continue;
    await removeTree(await ownedPath(root, entry, { existing: true }));
  }
}

/**
 * The Git mirror (`git-cache/<project>`) of a project that is no longer registered, removed on its own: it is the Runner's copy, holds nothing of the person's, and the next use would clone it again.
 * A mirror stays while it is recent (the age rule of the other strays), while any session that holds cleaning belongs to the project, and whenever the catalog cannot be read.
 * Returns what went and the bytes freed.
 * @param {string} root
 * @param {Set<string>} [inUse] project ids with a session that still holds cleaning
 */
export async function sweepOrphanMirrors(root, inUse = new Set()) {
  const catalogFound = await stat(path.join(root, 'catalog.json')).then(() => true, () => false);
  if (!catalogFound) return { removed: [], bytesFreed: 0 };
  const registered = new Set(await listRegisteredIds(root));
  const removed = [];
  let bytesFreed = 0;
  for (const name of await readdir(path.join(root, 'git-cache')).catch(() => [])) {
    if (name.startsWith('.') || registered.has(name) || inUse.has(name)) continue;
    const entry = `git-cache/${name}`;
    const found = await lstat(path.join(root, entry)).catch(() => null);
    if (!found || Date.now() - found.mtimeMs < STRAY_AGE_MS) continue;
    const bytes = await sizeOf(path.join(root, entry)).catch(() => 0);
    await removeTree(await ownedPath(root, entry, { existing: true }));
    removed.push(entry); bytesFreed += bytes;
  }
  return { removed, bytesFreed };
}
