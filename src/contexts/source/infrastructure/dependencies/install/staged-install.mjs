import yaml from 'js-yaml';
import { randomUUID } from 'node:crypto';
import { access, mkdir, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { checkedFile, optionalFile } from '../../git/working-copy/checked-files.mjs';
import { cachesOf } from './dependency-installer.mjs';
import { installerConfig } from './installer-config.mjs';
import { runInstaller } from './run-installer.mjs';
import { dependencyKey, projectDirs } from '../key/dependency-key.mjs';
import { DEPENDENCY_GROUPS, MANAGER_CONFIGS } from '../key/dependency-key.constants.mjs';
import { installerCommand } from './installer-command.mjs';
import { localFingerprint, stagedPairs, swapSpecs } from '../packages/local-packages.mjs';
import { NEW_FILE } from '../../../../../shared/files/paths/owned-paths.constants.mjs';

/** A package.json and the local packages it names, copied to where the install runs. */
async function stagePackage({ dir, target, relative, localPackages }) {
  await mkdir(target, { recursive: true, mode: 0o700 });
  const file = path.join(target, 'package.json');
  await writeFile(file, (await checkedFile(path.join(dir, 'package.json'))).bytes, NEW_FILE);
  let bytes = await readFile(file);
  const external = localPackages && { target: local => path.resolve(localPackages.from, relative, local), staging: true };
  const digest = await localFingerprint(dir, bytes, target, undefined, external);
  const swapped = external?.staged.size ? external.staged : null;
  // Only the staged copies name the package's place in the session; the person's files and the session's workspace keep their own text.
  if (swapped) {
    bytes = swapSpecs(bytes, [...swapped]);
    await writeFile(file, bytes, { mode: 0o600 });
  }
  return { target, bytes, digest, swapped };
}

/** What the install reads, copied from the session: package.json of each project, lockfile and the manager's own settings. */
async function stageProject(temp, { workspace, installRoot, lockName, lockfileAbsent, install, localPackages }) {
  const app = await realpath(workspace), source = await realpath(installRoot);
  const packages = [], staged = new Map();
  for (const dir of projectDirs(source, app, install)) {
    const relative = path.relative(app, dir);
    const copy = await stagePackage({ dir, target: path.join(temp, path.relative(source, dir)), relative, localPackages });
    if (copy.swapped) staged.set(relative, copy.swapped);
    packages.push(copy);
  }
  if (!lockfileAbsent) {
    const lockBytes = (await checkedFile(path.join(source, lockName))).bytes;
    await writeFile(path.join(temp, lockName), staged.size ? swapSpecs(lockBytes, stagedPairs(staged)) : lockBytes, NEW_FILE);
  }
  for (const name of MANAGER_CONFIGS) {
    const bytes = await optionalFile(path.join(source, name));
    if (bytes) await writeFile(path.join(temp, name), bytes, NEW_FILE);
  }
  return { app: path.join(temp, path.relative(source, app)), packages, staged };
}

/** Berry would otherwise install into its zip cache; the session copy needs a node_modules tree. */
async function keepNodeModules(temp, berryScopes) {
  const file = path.join(temp, '.yarnrc.yml');
  let current;
  try { current = yaml.load(await readFile(file, 'utf8').catch(() => '')) ?? {}; } catch { current = null; }
  requireCondition(current && typeof current === 'object' && !Array.isArray(current), 'YARN_CONFIG_INVALID');
  delete current.yarnPath;
  await writeFile(file, yaml.dump({ ...current, nodeLinker: 'node-modules', npmScopes: { ...current.npmScopes, ...berryScopes } }), { mode: 0o600 });
}

/** A corrupt package cache is erased and the install runs once more. */
async function runWithCleanCache(run, { install, root }) {
  try { return await run(); } catch (error) {
    if (error.code !== 'DEPENDENCY_CACHE_CORRUPT') throw error;
    await Promise.all(cachesOf(install).map(name => ownedPath(root, name).then(dir => rm(dir, { recursive: true, force: true }))));
    console.error('[runner] Corrigido: cache de pacotes corrompido apagado; repetindo a instalação uma vez.');
    return run();
  }
}

/** An app with no dependencies is a valid one, and npm leaves no folder for it. */
function asksForNothing({ bytes }) {
  const manifest = JSON.parse(bytes);
  return !manifest.workspaces && DEPENDENCY_GROUPS.every(group => !Object.keys(manifest[group] ?? {}).length);
}

async function assertUnchanged({ target, bytes, digest, swapped }) {
  const now = await localFingerprint(target, bytes, undefined, undefined, swapped ? { target: local => path.join(target, local) } : undefined);
  requireCondition(now.equals(digest), 'PREFLIGHT_STALE');
}

/** Installs in a folder of its own and only then takes the place of `deps/<key>`: an install cut in the middle never passes for a complete one. */
export async function installDependencies({ key, flags, node, registry, request, options }) {
  const { root, install, signal, token, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation } = options;
  const temp = await ownedPath(root, `deps/${key}.tmp-${randomUUID()}`);
  await mkdir(temp, { mode: 0o700 });
  try {
    const { app, packages, staged } = await stageProject(temp, { ...request, install, localPackages: options.localPackages });
    requireCondition((await dependencyKey(app, node.version, registry, install, flags, staged.size ? { staged } : undefined)).key === key, 'PREFLIGHT_STALE');
    const config = await installerConfig({ url: request.url, token, flags, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation, root });
    if (install.berry) await keepNodeModules(temp, config.berryScopes);
    const { file, args } = await installerCommand({ install, locked: !request.lockfileAbsent, node, root, config, signal });
    await runWithCleanCache(() => config.withNpmrc(temp, () => runInstaller(file, args, { cwd: temp, env: config.env(temp, node.nodePath, install.berry), signal })), { install, root });
    for (const copy of packages) await assertUnchanged(copy);
    const modules = path.join(temp, 'node_modules');
    if (packages.every(asksForNothing)) await mkdir(modules, { recursive: true });
    await access(modules);
    const marker = await open(path.join(temp, '.complete'), 'wx', 0o600);
    await marker.close();
    await rename(temp, await ownedPath(root, `deps/${key}`));
  } finally { await rm(temp, { recursive: true, force: true }); }
}
