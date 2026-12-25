import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../shared/files/owned-paths.mjs';
import { checkedFile, optionalFile } from '../git/checked-files.mjs';
import { localFingerprint, stagedPairs, swapSpecs } from './local-packages.mjs';
import { parseNpmrc } from './registry.mjs';

const INSTALL_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies', 'overrides', 'workspaces', 'engines', 'packageManager', 'os', 'cpu'];
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];

export function installManifest(bytes) {
  let pkg;
  try { pkg = JSON.parse(bytes.toString('utf8')); } catch { return bytes; }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return bytes;
  const scripts = Object.fromEntries(INSTALL_SCRIPTS.filter(name => typeof pkg.scripts?.[name] === 'string').map(name => [name, pkg.scripts[name]]));
  return Buffer.from(JSON.stringify({ ...Object.fromEntries(INSTALL_FIELDS.filter(field => field in pkg).map(field => [field, pkg[field]])), scripts }));
}

export const MANAGER_CONFIGS = ['.yarnrc.yml', 'pnpm-workspace.yaml'];
export const lockfileOf = install => install.manager ? install.lockfile : 'package-lock.json';
const usesNpmLock = install => !install.manager || install.manager === 'npm';

/** The root's and every workspace member's directory; the app's own is always one of them. */
export function projectDirs(rootDir, base, install) {
  const dirs = new Set([rootDir, base, ...(install.members ?? []).map(member => path.resolve(rootDir, member))]);
  for (const dir of dirs) requireCondition(dir === rootDir || inside(rootDir, dir), 'PATH_ESCAPE');
  return [...dirs].sort();
}

// Where packages come from and how the installer authenticates stay with the Runner; everything else in the project's .npmrc applies as in its CI.
const RUNNER_NPM_KEYS = /^(?:registry|@[^:]+:registry|\/\/.*|_auth.*|_password|username|email|always-auth|cafile|ca|cert|key|strict-ssl|proxy|https-proxy|noproxy|cache|cache-dir|store-dir|userconfig|globalconfig|prefix)$/i;

/** The install settings of the project's own .npmrc at the install root; none when it has no .npmrc (npm defaults). */
async function projectNpmConfig(rootDir) {
  const bytes = await optionalFile(path.join(rootDir, '.npmrc'));
  return Object.entries(bytes ? parseNpmrc(bytes.toString('utf8')) : {})
    .filter(([key, value]) => !RUNNER_NPM_KEYS.test(key) && !/[\r\n\0]/.test(key + value))
    .sort(([a], [b]) => a.localeCompare(b));
}

/**
 * `localPackages` is only for Desenvolver: `{ from }` is the person's own project folder that `workspace` is a copy of, so a `file:` package outside it
 * (or an archive) resolves as `npm install` would on their machine; `{ staged }` (folder -> original path -> staged path) re-derives the same key from the staged copies.
 */
export async function dependencyKey(workspace, nodeVersion, registry, install = {}, npmConfig = undefined, localPackages = undefined) {
  const base = await realpath(workspace);
  const rootDir = await realpath(path.resolve(base, install.root ?? '.'));
  const dirs = projectDirs(rootDir, base, install);
  const lockName = lockfileOf(install);
  const staged = localPackages?.staged;
  const unstaged = pairs => bytes => bytes && pairs?.length ? swapSpecs(bytes, pairs.map(([from, to]) => [to, from])) : bytes;
  const lockBytes = unstaged(staged && stagedPairs(staged))(lockName ? await optionalFile(path.join(rootDir, lockName)) : undefined);
  const config = npmConfig ?? await projectNpmConfig(rootDir);
  const hash = createHash('sha256');
  const feed = value => hash.update(String(value.length)).update(':').update(value);
  let usedOutside = false;
  for (const dir of dirs) {
    const bytes = await checkedFile(path.join(dir, 'package.json')).then(file => file.bytes, error => {
      if (error.code === 'ENOENT' && dir !== base) throw new RunnerError('PACKAGE_LAYOUT_UNSUPPORTED', { reason: `o pacote ${path.relative(rootDir, dir)} do workspace não está na cópia do projeto` });
      throw error;
    });
    const relative = path.relative(base, dir);
    const external = localPackages && { target: staged ? local => staged.get(relative)?.has(local) ? path.join(dir, staged.get(relative).get(local)) : undefined : local => path.resolve(localPackages.from, relative, local), staging: !staged };
    const own = unstaged(staged && [...staged.get(relative) ?? []])(bytes);
    feed(Buffer.from(path.relative(rootDir, dir)));
    feed(installManifest(own));
    feed(await localFingerprint(dir, own, undefined, dirs.length === 1 && usesNpmLock(install) ? lockBytes : undefined, external));
    usedOutside ||= external?.found.size > 0;
  }
  for (const name of MANAGER_CONFIGS) feed(await optionalFile(path.join(rootDir, name)) ?? Buffer.alloc(0));
  for (const value of [Buffer.from(lockBytes ? 'lock-present' : 'lock-absent'), lockBytes ?? Buffer.alloc(0), Buffer.from(String(nodeVersion)), Buffer.from(registry), Buffer.from(JSON.stringify(config)),
    Buffer.from(JSON.stringify([install.manager ?? 'npm', install.version ?? null, install.berry ?? false, install.command ?? null]))]) feed(value);
  return { key: hash.digest('hex'), lockfileAbsent: !lockBytes, npmConfig: config, ...(usedOutside ? { outside: true } : {}) };
}
