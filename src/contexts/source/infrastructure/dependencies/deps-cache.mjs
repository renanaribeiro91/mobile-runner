import { access, mkdir, utimes } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../shared/files/toolchain-locks.mjs';
import { dependencyKey } from './dependency-key.mjs';
import { dependencyRequest } from './dependency-request.mjs';
import { queueInstall } from './install-queue.mjs';
import { placeModules } from './session-modules.mjs';
import { installDependencies } from './staged-install.mjs';

/** True when this exact dependency key was installed before: Start can reuse it without the registry. */
export async function dependenciesCached(key, root = dataDir) {
  // Read-only existence check of a hex-named marker; installs still go through ownedPath.
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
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

/** The project's dependencies in the session: installed once for each set of versions and reused by every session that asks for the same. */
export async function ensureDependencies(workspace, node, registry, { mode, token, scopes = {}, corporateCaFile, root = dataDir, chainError = null, allowRegistryTlsRelaxation = true, signal, install = {}, localPackages } = {}) {
  signal?.throwIfAborted();
  const request = await dependencyRequest(workspace, node, registry, { mode, token, corporateCaFile, root, install });
  const currentKey = () => dependencyKey(workspace, node.version, registry, install, undefined, localPackages);
  const { key, lockfileAbsent, npmConfig: flags } = await currentKey();
  await mkdir(await ownedPath(root, 'deps'), { recursive: true, mode: 0o700 });
  return queueInstall(signal, async () => {
    signal?.throwIfAborted();
    const lock = await ownedPath(root, 'deps/.lock');
    const handle = await takeToolchainLock(lock);
    try {
      if (!await reuseInstalled(key, root)) await installDependencies({ key, flags, node, registry, request: { ...request, workspace, lockfileAbsent },
        options: { root, install, localPackages, signal, token, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation } });
      signal?.throwIfAborted();
      requireCondition((await currentKey()).key === key, 'PREFLIGHT_STALE');
      await placeModules({ key, root, mode, workspace, installRoot: request.installRoot, relativeRoot: request.relativeRoot, install });
      return { key, nodeModulesPath: path.join(request.installRoot, 'node_modules'), lockfileAbsent };
    } finally { await releaseToolchainLock(handle, lock); }
  });
}
