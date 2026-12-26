import { access, mkdir, utimes } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../../shared/files/locks/toolchain-locks.mjs';
import { dependencyKey } from '../key/dependency-key.mjs';
import { LOCK_POLL_MS, LOCK_WAIT_MS } from './deps-cache.constants.mjs';
import { dependencyRequest } from '../key/dependency-request.mjs';
import { queueInstall } from '../install/install-queue.mjs';
import { placeModules } from './session-modules.mjs';
import { installDependencies } from '../install/staged-install.mjs';
import { DIGEST } from '../../../../../shared/domain/values/state/digests.constants.mjs';

/** True when this exact dependency key was installed before: Start can reuse it without the registry. */
export async function dependenciesCached(key, root = dataDir) {
  // Read-only existence check of a hex-named marker; installs still go through ownedPath.
  if (!DIGEST.test(key)) return false;
  return access(path.join(root, 'deps', key, '.complete')).then(() => true, () => false);
}

/** Whether these dependencies are already installed. The marker's mtime is the cache's last use: cleaning evicts the least recently used. */
async function reuseInstalled(key, root) {
  try {
    const marker = await ownedPath(root, `deps/${key}/.complete`, { existing: true });
    await access(marker);
    const now = new Date();
    await utimes(marker, now, now).catch(() => {});
    return true;
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

/** Lock file -> who holds it in this process now. */
const holders = new Map();

/** The cleaning of this folder holds the lock for a moment: that is waited for. Another Runner installing holds it for long, and that is said. */
async function takeSoon(file) {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { return await takeToolchainLock(file); }
    catch (error) { if (error.code !== 'RUNNER_BUSY' || Date.now() >= deadline) throw error; }
    await delay(LOCK_POLL_MS);
  }
}

/** `deps/.lock` stays taken while anyone in this process installs or links, so cleaning (here or in another Runner) waits for the last one. */
async function whileLocked(file, work) {
  let holder = holders.get(file);
  if (!holder?.users) {
    const before = holder?.released;
    holder = { users: 0, taken: Promise.resolve(before).then(() => takeSoon(file)) };
    holders.set(file, holder);
  }
  holder.users++;
  let handle;
  try {
    handle = await holder.taken;
    return await work();
  } finally {
    if (!--holder.users && handle) await (holder.released = releaseToolchainLock(handle, file));
  }
}

/** The project's dependencies in the session: installed once for each set of versions and reused by every session that asks for the same. */
export async function ensureDependencies(workspace, node, registry, { mode, token, scopes = {}, corporateCaFile, root = dataDir, chainError = null, allowRegistryTlsRelaxation = true, signal, install = {}, localPackages } = {}) {
  signal?.throwIfAborted();
  const request = await dependencyRequest(workspace, node, registry, { mode, token, corporateCaFile, root, install });
  const currentKey = () => dependencyKey(workspace, node.version, registry, install, undefined, localPackages);
  const { key, lockfileAbsent, npmConfig: flags } = await currentKey();
  await mkdir(await ownedPath(root, 'deps'), { recursive: true, mode: 0o700 });
  const lock = await ownedPath(root, 'deps/.lock');
  async function place() {
    signal?.throwIfAborted();
    requireCondition((await currentKey()).key === key, 'PREFLIGHT_STALE');
    await placeModules({ key, root, mode, workspace, installRoot: request.installRoot, relativeRoot: request.relativeRoot, install });
    return { key, nodeModulesPath: path.join(request.installRoot, 'node_modules'), lockfileAbsent };
  }
  // What is already installed is only linked: it does not wait behind another session's install.
  const reused = await dependenciesCached(key, root) && await whileLocked(lock, async () => await reuseInstalled(key, root) ? place() : null);
  return reused || queueInstall(signal, () => {
    signal?.throwIfAborted();
    return whileLocked(lock, async () => {
      if (!await reuseInstalled(key, root)) await installDependencies({ key, flags, node, registry, request: { ...request, workspace, lockfileAbsent },
        options: { root, install, localPackages, signal, token, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation } });
      return place();
    });
  });
}
