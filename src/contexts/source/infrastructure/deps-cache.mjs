import yaml from 'js-yaml';
import { randomUUID } from 'node:crypto';
import { access, lstat, mkdir, open, readFile, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../shared/files/toolchain-locks.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { installCommand } from '../../toolchain/domain/install-command.mjs';
import { PACKAGE_MANAGER_VERSIONS } from '../../toolchain/infrastructure/toolchains.mjs';
import { checkedFile, optionalFile } from './checked-files.mjs';
import { cloneTree } from './clone-tree.mjs';
import { cachesOf, installerConfig, packageManagerBin, runInstaller } from './dependency-installer.mjs';
import { MANAGER_CONFIGS, dependencyKey, lockfileOf, projectDirs } from './dependency-key.mjs';
import { linkEntries, memberLinks } from './link-dependencies.mjs';
import { localFingerprint, stagedPairs, swapSpecs } from './local-packages.mjs';

let queue = Promise.resolve();

// Maps npm's own error codes to a causal Runner code; anything else stays a network failure.
/** True when this exact dependency key was installed before: Start can reuse it without the registry. */
export async function dependenciesCached(key, root = dataDir) {
  // Read-only existence check of a hex-named marker; installs still go through ownedPath.
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  return access(path.join(root, 'deps', key, '.complete')).then(() => true, () => false);
}

export async function ensureDependencies(workspace, node, registry, { mode, token, scopes = {}, corporateCaFile, root = dataDir, chainError = null, allowRegistryTlsRelaxation = true, signal, install = {}, localPackages } = {}) {
  signal?.throwIfAborted();
  requireCondition(['web', 'native'].includes(mode) && path.isAbsolute(node.nodePath) && path.isAbsolute(node.npmCliPath), 'CONFIG_INVALID');
  requireCondition(path.resolve(root) === path.resolve(dataDir) || inside(path.resolve(dataDir), path.resolve(root)), 'CONFIG_INVALID');
  requireCondition(inside(path.resolve(root), path.resolve(workspace)), 'CONFIG_INVALID');
  const installRoot = path.resolve(workspace, install.root ?? '.');
  requireCondition(installRoot === path.resolve(workspace) || inside(path.resolve(root), installRoot), 'CONFIG_INVALID');
  const manager = install.manager ?? 'npm';
  const lockName = lockfileOf(install);
  const relativeRoot = path.relative(root, installRoot);
  await ownedPath(root, relativeRoot, { existing: true });
  await ownedPath(root, path.join(relativeRoot, 'package.json'), { existing: true });
  if (lockName) await ownedPath(root, path.join(relativeRoot, lockName));
  let url;
  try { url = new URL(registry); } catch { throw new RunnerError('CONFIG_INVALID'); }
  requireCondition(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash, 'CONFIG_INVALID');
  requireCondition(token === undefined || (typeof token === 'string' && token.length > 0 && !/[\r\n]/.test(token)), 'CONFIG_INVALID');
  requireCondition(corporateCaFile === undefined || (path.isAbsolute(corporateCaFile) && !/[\r\n]/.test(corporateCaFile)), 'CONFIG_INVALID');
  const { key, lockfileAbsent, npmConfig: flags } = await dependencyKey(workspace, node.version, registry, install, undefined, localPackages);
  await mkdir(await ownedPath(root, 'deps'), { recursive: true, mode: 0o700 });
  const previous = queue;
  const ready = new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    previous.then(() => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else resolve();
    });
  });
  const operation = ready.then(async () => {
    signal?.throwIfAborted();
    const lock = await ownedPath(root, 'deps/.lock');
    const handle = await takeToolchainLock(lock);
    try {
      const final = await ownedPath(root, `deps/${key}`);
      let complete = false;
      try {
        const marker = await ownedPath(root, `deps/${key}/.complete`, { existing: true });
        await access(marker);
        // The marker's mtime is the cache's last use: cache.prune evicts the least recently used.
        const now = new Date(); await utimes(marker, now, now).catch(() => {});
        complete = true;
      }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!complete) {
        const tempName = `deps/${key}.tmp-${randomUUID()}`;
        const temp = await ownedPath(root, tempName); await mkdir(temp, { mode: 0o700 });
        try {
          const app = await realpath(workspace);
          const source = await realpath(installRoot);
          const appInTemp = path.join(temp, path.relative(source, app));
          const copies = [], staged = new Map();
          for (const dir of projectDirs(source, app, install)) {
            const target = path.join(temp, path.relative(source, dir));
            await mkdir(target, { recursive: true, mode: 0o700 });
            await writeFile(path.join(target, 'package.json'), (await checkedFile(path.join(dir, 'package.json'))).bytes, { flag: 'wx', mode: 0o600 });
            let bytes = await readFile(path.join(target, 'package.json'));
            const relative = path.relative(app, dir);
            const external = localPackages && { target: local => path.resolve(localPackages.from, relative, local), staging: true };
            const digest = await localFingerprint(dir, bytes, target, undefined, external);
            // Only the staged copies name the package's place in the session; the person's files and the session's workspace keep their own text.
            if (external?.staged.size) {
              staged.set(relative, external.staged);
              bytes = swapSpecs(bytes, [...external.staged]);
              await writeFile(path.join(target, 'package.json'), bytes, { mode: 0o600 });
            }
            copies.push({ target, bytes, digest, outside: Boolean(external?.staged.size) });
          }
          if (!lockfileAbsent) {
            const lockBytes = (await checkedFile(path.join(source, lockName))).bytes;
            await writeFile(path.join(temp, lockName), staged.size ? swapSpecs(lockBytes, stagedPairs(staged)) : lockBytes, { flag: 'wx', mode: 0o600 });
          }
          for (const name of MANAGER_CONFIGS) {
            const bytes = await optionalFile(path.join(source, name));
            if (bytes) await writeFile(path.join(temp, name), bytes, { flag: 'wx', mode: 0o600 });
          }
          requireCondition((await dependencyKey(appInTemp, node.version, registry, install, flags, staged.size ? { staged } : undefined)).key === key, 'PREFLIGHT_STALE');
          const config = await installerConfig({ url, token, flags, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation, root });
          // Berry would otherwise install into its zip cache; the session copy needs a node_modules tree.
          if (install.berry) {
            let current;
            try { current = yaml.load(await readFile(path.join(temp, '.yarnrc.yml'), 'utf8').catch(() => '')) ?? {}; } catch { current = null; }
            requireCondition(current && typeof current === 'object' && !Array.isArray(current), 'YARN_CONFIG_INVALID');
            delete current.yarnPath;
            await writeFile(path.join(temp, '.yarnrc.yml'), yaml.dump({ ...current, nodeLinker: 'node-modules', npmScopes: { ...current.npmScopes, ...config.berryScopes } }), { mode: 0o600 });
          }
          const [head, ...rest] = installCommand({ manager, berry: install.berry, locked: !lockfileAbsent, command: install.command });
          let file = node.nodePath, args;
          if (head === 'npm') args = [node.npmCliPath, ...rest];
          else if (head === 'node') args = rest;
          else if (head === 'yarn' || head === 'pnpm') {
            const same = head === manager;
            args = [await packageManagerBin(head, same ? install.version : PACKAGE_MANAGER_VERSIONS[head], same && install.berry, { node, root, config, signal }), ...rest];
          } else {
            requireCondition(!/[\\/]/.test(head), 'COMMAND_INVALID');
            file = await resolveBinary(head, { env: { PATH: [path.dirname(node.nodePath), process.env.PATH ?? ''].join(path.delimiter) } });
            args = rest;
          }
          const runInstall = () => config.withNpmrc(temp, () => runInstaller(file, args, { cwd: temp, env: config.env(temp, node.nodePath, install.berry), signal }));
          await runInstall().catch(async error => {
            if (error.code !== 'DEPENDENCY_CACHE_CORRUPT') throw error;
            await Promise.all(cachesOf(install).map(name => ownedPath(root, name).then(dir => rm(dir, { recursive: true, force: true }))));
            console.error('[runner] Corrigido: cache de pacotes corrompido apagado; repetindo a instalação uma vez.');
            return runInstall();
          });
          for (const copy of copies) requireCondition((await localFingerprint(copy.target, copy.bytes, undefined, undefined, copy.outside ? { target: local => path.join(copy.target, local) } : undefined)).equals(copy.digest), 'PREFLIGHT_STALE');
          await access(path.join(temp, 'node_modules'));
          const marker = await open(path.join(temp, '.complete'), 'wx', 0o600); await marker.close();
          await rename(temp, final);
        } finally { await rm(temp, { recursive: true, force: true }); }
      }
      signal?.throwIfAborted();
      requireCondition((await dependencyKey(workspace, node.version, registry, install, undefined, localPackages)).key === key, 'PREFLIGHT_STALE');
      const links = [], members = new Map();
      for (const dir of projectDirs(path.resolve(installRoot), path.resolve(workspace), install)) {
        const relative = path.relative(installRoot, dir);
        const modules = await ownedPath(root, path.join('deps', key, relative, 'node_modules'), { existing: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
        const destination = await ownedPath(root, path.join(relativeRoot, relative, 'node_modules'));
        const cached = await ownedPath(root, path.join('deps', key, relative), { existing: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
        if (cached) members.set(await realpath(cached), path.dirname(destination));
        if (!modules) continue;
        try { await lstat(destination); throw new RunnerError('RUNNER_BUSY'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        links.push({ modules, destination });
      }
      for (const { modules, destination } of links) {
        const internal = mode === 'web' && members.size > 1 ? await memberLinks(modules, destination, members) : [];
        if (internal.length) await linkEntries(modules, destination, internal);
        else if (mode === 'web') await symlink(modules, destination, process.platform === 'win32' ? 'junction' : 'dir');
        else await cloneTree(modules, destination, { root });
      }
      return { key, nodeModulesPath: path.join(installRoot, 'node_modules'), lockfileAbsent };
    } finally { await releaseToolchainLock(handle, lock); }
  });
  queue = Promise.allSettled([previous, operation]).then(() => {});
  return operation;
}
