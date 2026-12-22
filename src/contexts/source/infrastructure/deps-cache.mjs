import { parseNpmrc, readUserNpmrc, registryTlsEnv } from './registry.mjs';
import { createHash } from 'node:crypto';
import yaml from 'js-yaml';
import { readFile, mkdir, symlink, copyFile, stat, open, rm, access, lstat, realpath, readdir, writeFile, chmod, utimes } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { constants } from 'node:fs';
import { spawn } from '../../../shared/process/child.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { dataDir } from '../../../shared/files/paths.mjs';
import { ownedPath, inside } from '../../../shared/files/owned-paths.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { cloneTree } from './clone-tree.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { sanitizeLogEvent } from '../../../shared/text/sanitize.mjs';
import { installCommand } from '../../toolchain/domain/install-command.mjs';
import { PACKAGE_MANAGER_VERSIONS } from '../../toolchain/infrastructure/toolchains.mjs';
import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../shared/files/toolchain-locks.mjs';
import { DISK_FULL_OUTPUT, freeBytesOf } from '../../../shared/files/disk-free.mjs';

let queue = Promise.resolve();

const MAX_LOCAL_BYTES = 256 * 1024 * 1024;
const blockedName = name => name.startsWith('.') || /^(?:node_modules|secrets?|credentials?|private|passwords?|tokens?|api[._-]?keys?|service[._-]?accounts?|id_(?:rsa|ed25519|ecdsa))(?:[._-]|$)/i.test(name) || /^(?:google-services\.json|googleservice-info\.plist|app-values\.local\.yml|gradle\.properties)$/i.test(name) || /\.(?:pem|p12|keystore|jks|key|pfx|p8|mobileprovision)$/i.test(name);
const unchanged = (a, b) => ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].every(key => a[key] === b[key]);

async function checkedEntry(location, directory) {
  const before = await lstat(location, { bigint: true });
  requireCondition(!before.isSymbolicLink() && (directory ? before.isDirectory() : before.isFile() && before.nlink === 1n), 'PATH_ESCAPE');
  requireCondition(await realpath(location) === location, 'PATH_ESCAPE');
  return before;
}

async function checkedFile(location) {
  const before = await checkedEntry(location, false);
  requireCondition(before.size <= BigInt(MAX_LOCAL_BYTES), 'PATH_ESCAPE');
  const handle = await open(location, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    requireCondition(unchanged(before, await handle.stat({ bigint: true })), 'PREFLIGHT_STALE');
    const bytes = await handle.readFile();
    requireCondition(unchanged(before, await handle.stat({ bigint: true })) && unchanged(before, await lstat(location, { bigint: true })) && bytes.length === Number(before.size), 'PREFLIGHT_STALE');
    requireCondition(await realpath(location) === location, 'PREFLIGHT_STALE');
    return { bytes, mode: Number(before.mode & 0o777n) };
  } finally { await handle.close(); }
}

const ARCHIVE = /\.(?:tgz|tar\.gz|tar)$/i;

// A spec's path as it stands in the manifest or lockfile, with and without the `file:` prefix; exact string values only.
function swapSpecs(bytes, pairs) {
  let text = bytes.toString('utf8');
  for (const [from, to] of pairs) for (const [a, b] of [[`file:${from}`, `file:${to}`], [from, to]]) text = text.split(JSON.stringify(a)).join(JSON.stringify(b));
  return Buffer.from(text);
}

/** `external` (Desenvolver only): `target(local)` is where a package outside the project (or an archive) lives on this computer; the ones found land in `external.found`. */
function localReferences(workspace, manifestBytes, lockBytes, external) {
  let manifest;
  try { manifest = JSON.parse(manifestBytes.toString('utf8')); }
  catch { throw new RunnerError('CONFIG_INVALID'); }
  const roots = new Set();
  // The working copy holds only the project: a local package outside it (or a hidden/secret file) is not there to install, as in CI.
  function resolveLocal(spec, name = '', declared = true) {
    const local = spec.slice(5);
    const resolved = path.resolve(workspace, local);
    if (external && local && !/[%?#\x00-\x1f]/.test(local) && !local.startsWith('//')) {
      const within = inside(workspace, resolved) && !ARCHIVE.test(local) && path.relative(workspace, resolved).split(path.sep).every(part => !blockedName(part));
      if (!within) {
        const target = external.target(local) ?? spec;
        if (declared) external.found.set(target, { target, spec, name, local });
        return { target };
      }
    }
    const kept = local && !/[\\%?#:\x00-\x1f]/.test(local) && !path.isAbsolute(local) && !path.win32.isAbsolute(local) && !local.startsWith('//') && !local.split('/').includes('..')
      && inside(workspace, resolved) && path.relative(workspace, resolved).split(path.sep).every(part => !blockedName(part));
    if (!kept) throw new RunnerError('PATH_ESCAPE', { cause: `a dependência ${name ? `${name} ` : ''}aponta para ${spec}, fora da pasta do projeto: o Runner (como a esteira) só instala o que está no repositório. Coloque o pacote dentro do projeto ou publique-o no registro.` });
    return path.relative(workspace, resolved);
  }
  function collect(value, name = '') {
    if (typeof value === 'string' && value.startsWith('file:')) { const found = resolveLocal(value, name); if (typeof found === 'string') roots.add(found); }
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) collect(child, Array.isArray(value) ? name : key);
  }
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    collect(manifest[group]);
  }
  collect(manifest.overrides);
  const references = [...roots].sort();
  requireCondition(references.every((value, i) => !references.slice(0, i).some(parent => inside(parent, value))), 'PATH_ESCAPE');
  if (lockBytes) {
    let lock;
    try { lock = JSON.parse(lockBytes.toString('utf8')); }
    catch { throw new RunnerError('CONFIG_INVALID'); }
    function check(value, name = '') {
      if (typeof value === 'string' && value.startsWith('file:')) {
        const found = resolveLocal(value, name, false);
        if (!(typeof found === 'string' ? roots.has(found) : external.found.has(found.target))) throw new RunnerError('PATH_ESCAPE', { cause: `o package-lock.json aponta ${name ? `${name} ` : ''}para ${value}, que o package.json não declara. Rode npm install no projeto e faça commit do lockfile.` });
      } else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) check(child, Array.isArray(value) || ['resolved', 'version', 'from'].includes(key) ? name : key.replace(/^.*node_modules\//, ''));
    }
    check(lock);
  }
  return references;
}

const STAGED = '.runner-local';
const missingPackage = ({ name, spec }) => new RunnerError('PATH_ESCAPE', { cause: `a dependência ${name ? `${name} ` : ''}aponta para ${spec}, que não existe neste computador. Confira o caminho ou gere o pacote de novo.` });

async function localFingerprint(workspace, manifestBytes, destination, lockBytes, external) {
  const base = await realpath(workspace);
  requireCondition((await lstat(workspace)).isDirectory(), 'PATH_ESCAPE');
  if (external) { external.found = new Map(); external.staged = new Map(); }
  const refs = localReferences(base, manifestBytes, lockBytes, external);
  const hash = createHash('sha256');
  let total = 0;
  // `label` is the entry's path inside the staged tree; an outside package keeps its own source path apart from it.
  async function visit(source, label, root = false, outside = false) {
    const stat = await lstat(source, { bigint: true });
    requireCondition(!stat.isSymbolicLink() && (stat.isDirectory() || stat.isFile() && stat.nlink === 1n), 'PATH_ESCAPE');
    // Arquivos file: (tarballs) podem conter entradas não verificáveis antes da extração.
    requireCondition(!root || outside || stat.isDirectory(), 'PATH_ESCAPE');
    if (stat.isDirectory()) {
      const before = await checkedEntry(source, true);
      hash.update(JSON.stringify(['dir', label])).update('\n');
      if (destination) await mkdir(path.join(destination, label), { recursive: true, mode: 0o700 });
      const children = (await readdir(source)).sort();
      for (const name of children) {
        // A package of the person's own comes with its .git and node_modules: they are not part of what gets installed.
        if (outside && blockedName(name)) continue;
        requireCondition(!blockedName(name), 'PATH_ESCAPE');
        await visit(path.join(source, name), path.join(label, name), false, outside);
      }
      requireCondition(unchanged(before, await lstat(source, { bigint: true })) && await realpath(source) === source, 'PREFLIGHT_STALE');
    } else {
      const { bytes, mode } = await checkedFile(source);
      // Dependências file: transitivas exigem outro snapshot; impedir que npm leia fora dele.
      if (path.basename(label) === 'package.json') requireCondition(localReferences(path.dirname(source), bytes).length === 0, 'PATH_ESCAPE');
      total += bytes.length;
      requireCondition(total <= MAX_LOCAL_BYTES, 'PATH_ESCAPE');
      hash.update(JSON.stringify(['file', label, mode])).update('\n').update(String(bytes.length)).update(':').update(bytes);
      if (destination) {
        const target = path.join(destination, label);
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
        await chmod(target, mode);
      }
    }
  }
  for (const reference of refs) {
    hash.update(JSON.stringify(['ref', reference])).update('\n');
    const parts = reference.split(path.sep);
    for (let i = 1; i < parts.length; i++) await checkedEntry(path.join(base, ...parts.slice(0, i)), true);
    await visit(path.join(base, reference), reference, true);
  }
  const outside = [];
  for (const item of external?.found.values() ?? []) {
    const real = await realpath(item.target).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw missingPackage(item); throw error; });
    const stat = await lstat(real);
    const name = path.basename(real);
    const package_ = stat.isDirectory() ? await lstat(path.join(real, 'package.json')).then(file => file.isFile(), () => false) : stat.isFile() && ARCHIVE.test(name);
    if (!package_ || blockedName(name)) throw new RunnerError('PATH_ESCAPE', { cause: `a dependência ${item.name ? `${item.name} ` : ''}aponta para ${item.spec}, que não é um pacote (.tgz ou pasta com package.json) que o Runner possa instalar.` });
    // Where the copy lives is told by the file's own place, so the same package always lands in the same folder.
    const label = `${STAGED}/${external.staging ? `${createHash('sha256').update(real).digest('hex').slice(0, 12)}-${name}` : name}`;
    outside.push({ item, real, label });
  }
  for (const { item, real, label } of outside.sort((a, b) => a.label.localeCompare(b.label))) {
    hash.update(JSON.stringify(['outside', label])).update('\n');
    await visit(real, label, true, true);
    external.staged.set(item.local, label);
  }
  return hash.digest();
}

const INSTALL_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies', 'bundledDependencies', 'overrides', 'workspaces', 'engines', 'packageManager', 'os', 'cpu'];
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepublish', 'preprepare', 'prepare', 'postprepare'];

export function installManifest(bytes) {
  let pkg;
  try { pkg = JSON.parse(bytes.toString('utf8')); } catch { return bytes; }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return bytes;
  const scripts = Object.fromEntries(INSTALL_SCRIPTS.filter(name => typeof pkg.scripts?.[name] === 'string').map(name => [name, pkg.scripts[name]]));
  return Buffer.from(JSON.stringify({ ...Object.fromEntries(INSTALL_FIELDS.filter(field => field in pkg).map(field => [field, pkg[field]])), scripts }));
}

const MANAGER_CONFIGS = ['.yarnrc.yml', 'pnpm-workspace.yaml'];
const lockfileOf = install => install.manager ? install.lockfile : 'package-lock.json';
const usesNpmLock = install => !install.manager || install.manager === 'npm';

/** The root's and every workspace member's directory; the app's own is always one of them. */
function projectDirs(rootDir, base, install) {
  const dirs = new Set([rootDir, base, ...(install.members ?? []).map(member => path.resolve(rootDir, member))]);
  for (const dir of dirs) requireCondition(dir === rootDir || inside(rootDir, dir), 'PATH_ESCAPE');
  return [...dirs].sort();
}

// A workspace member lives in the cache as its manifest only; links to it must reach the session's own copy.
async function memberLinks(source, destination, members, found = []) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name), to = path.join(destination, entry.name);
    const member = entry.isSymbolicLink() ? members.get(await realpath(from).catch(() => '')) : undefined;
    if (member) found.push({ from: member, to });
    else if (entry.isDirectory() && entry.name.startsWith('@')) await memberLinks(from, to, members, found);
  }
  return found;
}

// A Windows junction only points at folders: a file entry is copied.
export async function linkEntries(source, destination, links, platform = process.platform) {
  await mkdir(destination, { mode: 0o700 });
  const redirected = new Map(links.map(link => [link.to, link.from]));
  const visit = async (from, to) => {
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const target = path.join(to, entry.name), origin = path.join(from, entry.name);
      if (entry.isDirectory() && entry.name.startsWith('@') && links.some(link => link.to.startsWith(target + path.sep))) {
        await mkdir(target, { mode: 0o700 }); await visit(origin, target);
      } else if (platform === 'win32' && !(await stat(origin)).isDirectory()) await copyFile(origin, target);
      else await symlink(redirected.get(target) ?? origin, target, platform === 'win32' ? 'junction' : 'dir');
    }
  };
  await visit(source, destination);
}

async function optionalFile(location) {
  try { return (await checkedFile(location)).bytes; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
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

/** Every original path -> staged path pair across the install's folders; one path never stands for two different packages. */
function stagedPairs(staged) {
  const pairs = new Map();
  for (const map of staged.values()) for (const [from, to] of map) {
    requireCondition(!pairs.has(from) || pairs.get(from) === to, 'PATH_ESCAPE', { cause: `o caminho ${from} aponta para pacotes diferentes em pastas diferentes do workspace.` });
    pairs.set(from, to);
  }
  return [...pairs];
}

const INSTALLER_CACHES = ['npm-cache', 'yarn-cache', 'yarn-berry', 'pnpm-store', 'pnpm-cache'];
const cachesOf = install => install.manager === 'pnpm' ? ['pnpm-store', 'pnpm-cache'] : install.manager === 'yarn' ? [install.berry ? 'yarn-berry' : 'yarn-cache'] : ['npm-cache'];

// Maps npm's own error codes to a causal Runner code; anything else stays a network failure.
/** True when this exact dependency key was installed before: Start can reuse it without the registry. */
export async function dependenciesCached(key, root = dataDir) {
  // Read-only existence check of a hex-named marker; installs still go through ownedPath.
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  return access(path.join(root, 'deps', key, '.complete')).then(() => true, () => false);
}

export function npmFailureCode(stderr) {
  // A full disk breaks the install whatever else the installer printed after it.
  if (DISK_FULL_OUTPUT.test(stderr)) return 'DEPENDENCY_DISK_FULL';
  if (/\bE(?:401|403)\b|ENEEDAUTH|ERR_PNPM_FETCH_40[13]|HTTP code 40[13]|Request failed \\?"40[13]/.test(stderr)) return 'REGISTRY_AUTH_MISSING';
  // The source commit's package.json and lockfile disagree: fix the repository, not the Runner or network.
  if (/can only install packages when your package\.json and package-lock\.json|ERR_PNPM_OUTDATED_LOCKFILE|Your lockfile needs to be updated|YN0028/.test(stderr)) return 'DEPENDENCY_LOCK_OUT_OF_SYNC';
  // A cached tarball that no longer matches its recorded integrity: the Runner's own cache is at fault, not the project.
  if (/\bEINTEGRITY\b|ERR_PNPM_TARBALL_INTEGRITY|Integrity check failed for|YN0018/.test(stderr)) return 'DEPENDENCY_CACHE_CORRUPT';
  if (/\bERESOLVE\b|\bETARGET\b|\bE404\b|\bEUSAGE\b|ci can only install/.test(stderr)) return 'DEPENDENCY_INSTALL_FAILED';
  // Only a recognised network failure blames the network; anything else points at the session log.
  if (/\bE(?:CONNRESET|CONNREFUSED|TIMEDOUT|NOTFOUND|AI_AGAIN|NETUNREACH|HOSTUNREACH|SOCKETTIMEDOUT)\b|npm (?:error|ERR!) network|CERT_|certificate/i.test(stderr)) return 'REGISTRY_UNREACHABLE';
  return 'DEPENDENCY_INSTALL_FAILED';
}

/** Below this the install cannot finish; stopping here spares the minutes npm spends failing file by file. */
export const INSTALL_MIN_FREE_BYTES = 256 * 1024 ** 2;
const DISK_CHECK_MS = 3000;

/** Keeps only the output tail: enough for the causal error, bounded in memory. */
export function runInstaller(file, args, { cwd, env, signal, freeBytes = freeBytesOf }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = spawn(file, args, { cwd, env, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let failure, diskFull = false, stderr = '';
    // yarn Berry reports its errors on stdout.
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-16384); });
    const abort = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
    const diskWatch = setInterval(() => {
      freeBytes(cwd).then(free => { if (free < INSTALL_MIN_FREE_BYTES && !diskFull) { diskFull = true; abort(); } }, () => {});
    }, DISK_CHECK_MS);
    diskWatch.unref();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    child.once('error', error => { failure = error; });
    child.once('close', code => {
      clearInterval(diskWatch);
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) reject(signal.reason);
      else if (failure) reject(failure);
      else if (code === 0 && !diskFull) resolve();
      else {
        const reason = diskFull ? 'DEPENDENCY_DISK_FULL' : npmFailureCode(stderr);
        const { cause, ...output } = installerFailure(stderr);
        // The installer's line for a full disk is its internal code; the Runner's message already names the cause.
        reject(new RunnerError(reason, reason === 'DEPENDENCY_DISK_FULL' ? output : { ...output, ...(cause ? { cause } : {}) }));
      }
    });
  });
}

// The installer's pointers to its own debug files under the Runner's cache, not part of the cause.
const INSTALLER_POINTER = /^(?:A complete log of this run|For a full report see|\/\S+\.(?:log|txt)$)/;

/** The installer's own error lines, in its words (warnings left out): they go to the session log, and the first that names the problem is the cause. */
export function installerFailure(output) {
  const lines = sanitizeLogEvent({ message: output }).message.split(/\r?\n/).map(line => line.trimEnd());
  const errors = lines.filter(line => /^(?:npm (?:error|ERR!)|\s*ERR_PNPM_|error\b|.*\bYN\d{4}:.*\berror\b)/i.test(line))
    .map(line => line.replace(/^npm (?:error|ERR!) ?/, ''))
    .filter(line => !INSTALLER_POINTER.test(line));
  const shown = (errors.length ? errors : lines.filter(Boolean).slice(-30)).join('\n').replace(/\n{3,}/g, '\n\n').trim().split('\n');
  const cause = shown.find(line => line && !/^code \S+$/.test(line));
  return { source: 'Instalação das dependências', output: shown, ...(cause ? { cause: cause.trim() } : {}) };
}

/** The package server settings every installer reads: the .npmrc the Runner generates (never the repository's) and the child environment. */
async function installerConfig({ url, token, flags, scopes, corporateCaFile, chainError, allowRegistryTlsRelaxation, root }) {
  const registryUrl = url.href.endsWith('/') ? url.href : `${url.href}/`;
  const lines = [`registry=${registryUrl}`];
  if (token) lines.push(`//${url.host}${url.pathname.endsWith('/') ? url.pathname : url.pathname + '/'}:_authToken=${token}`);
  for (const [key, value] of flags) lines.push(`${key}=${value}`);
  for (const [key, value] of Object.entries(scopes)) if (/^@[a-z0-9][\w.-]*:registry$/i.test(key) && /^https:\/\/[^\s]+$/.test(value)) lines.push(`${key}=${value}`);
  const userNpmrc = await readUserNpmrc();
  // HOME is isolated, so carry the user's TLS choices exactly as the preflight ping does.
  // Lockfiles may resolve tarballs on other hosts (e.g. an artifact mirror); reuse only the user's own per-host tokens.
  for (const [name, value] of Object.entries(userNpmrc)) {
    if (/^\/\/[^\s]+?\/?:_authToken$/.test(name) && typeof value === 'string' && value && !/[\r\n\0]/.test(value) &&
      !lines.some(line => line.startsWith(`${name}=`))) lines.push(`${name}=${value}`);
  }
  for (const name of ['strict-ssl', 'cafile']) {
    const value = userNpmrc[name];
    if (name === 'cafile' && corporateCaFile) continue;
    if (typeof value === 'string' && !/[\r\n\0]/.test(value)) lines.push(`${name}=${value}`);
  }
  if (corporateCaFile) lines.push(`cafile=${corporateCaFile}`);
  const { env: tlsEnv, warning: tlsWarning } = registryTlsEnv({ registryUrl, npmrc: userNpmrc, env: process.env, chainError: chainError ?? null, allowRelaxation: allowRegistryTlsRelaxation });
  if (tlsWarning?.relaxed) console.error(`[runner] TLS_CHAIN_INCOMPLETE (registry host ${tlsWarning.host}): relaxamento de strict-ssl ativo somente para os instaladores deste registry. ${tlsWarning.fix}`);
  // yarn reads TLS choices from its own variables, not from .npmrc; Berry rejects the classic names.
  // The relaxation chosen for an incomplete chain reaches yarn from the same source as npm and pnpm.
  const strict = tlsEnv.npm_config_strict_ssl ?? lines.findLast(item => item.startsWith('strict-ssl='))?.slice(11);
  const cafile = lines.findLast(item => item.startsWith('cafile='))?.slice(7);
  const yarnTls = berry => berry ? { ...(strict ? { YARN_ENABLE_STRICT_SSL: strict } : {}), ...(cafile ? { YARN_HTTPS_CA_FILE_PATH: cafile } : {}) }
    : { ...(strict ? { YARN_STRICT_SSL: strict } : {}), ...(cafile ? { YARN_CAFILE: cafile } : {}) };
  // HOME stays isolated, but the tarball and store caches persist: without them every install re-downloads everything.
  const [npmCache, yarnCache, yarnBerry, pnpmStore, pnpmCache] = await Promise.all(INSTALLER_CACHES.map(name => ownedPath(root, name)));
  const caches = { npm_config_cache: npmCache, YARN_CACHE_FOLDER: yarnCache, YARN_GLOBAL_FOLDER: yarnBerry, npm_config_store_dir: pnpmStore, npm_config_cache_dir: pnpmCache };
  await mkdir(caches.npm_config_cache, { recursive: true, mode: 0o700 });
  const proxies = Object.fromEntries(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'].filter(name => process.env[name]).map(name => [name, process.env[name]]));
  // Berry takes scoped registries from .yarnrc.yml; tokens go by environment reference so no file holds them.
  const scopeEnv = {}, berryScopes = {};
  for (const [name, value] of Object.entries(scopes)) {
    if (!/^@[a-z0-9][\w.-]*:registry$/i.test(name) || !/^https:\/\/[^\s]+$/.test(value)) continue;
    const { host, pathname } = new URL(value);
    const scopeToken = lines.map(line => line.match(/^\/\/([^/]+?)(\/.*)?:_authToken=(.*)$/)).filter(found => found?.[1] === host && pathname.startsWith(found[2] ?? ''))
      .sort((a, b) => (b[2] ?? '').length - (a[2] ?? '').length)[0]?.[3];
    const variable = `MR_SCOPE_TOKEN_${Object.keys(berryScopes).length}`;
    berryScopes[name.slice(1, name.indexOf(':'))] = { npmRegistryServer: value, ...(scopeToken ? { npmAuthToken: `\${${variable}}` } : {}) };
    if (scopeToken) scopeEnv[variable] = scopeToken;
  }
  return {
    berryScopes,
    // Berry ignores .npmrc: it takes the server and token from its own variables.
    env: (home, nodePath, berry = false) => ({ ...windowsChildEnv(), USERPROFILE: home, PATH: [path.dirname(nodePath), process.env.PATH ?? ''].join(path.delimiter), HOME: home, HUSKY: '0', CI: 'true',
      npm_config_audit: 'false', npm_config_fund: 'false', npm_config_prefer_offline: 'true', YARN_ENABLE_TELEMETRY: '0', YARN_NPM_REGISTRY_SERVER: registryUrl,
      ...(token ? { YARN_NPM_AUTH_TOKEN: token } : {}), ...caches, ...scopeEnv, ...(corporateCaFile ? { NODE_EXTRA_CA_CERTS: corporateCaFile } : {}), ...yarnTls(berry), ...tlsEnv, ...proxies }),
    withNpmrc: async (dir, run) => {
      const npmrc = await open(path.join(dir, '.npmrc'), 'wx', 0o600);
      try { await npmrc.writeFile(lines.join('\n') + '\n'); } finally { await npmrc.close(); }
      try { return await run(); } finally { await rm(path.join(dir, '.npmrc'), { force: true }); }
    },
  };
}

/** yarn and pnpm are npm packages: installed once under dataDir with the project's Node and run as `node <bin>`; no global, no corepack. */
async function packageManagerBin(name, version, berry, { node, root, config, signal }) {
  const packageName = name === 'yarn' && berry ? '@yarnpkg/cli-dist' : name;
  const final = await ownedPath(root, `runtimes/package-managers/${name}@${version}`);
  const entry = async () => {
    const manifest = JSON.parse(await readFile(path.join(final, 'node_modules', packageName, 'package.json'), 'utf8'));
    return path.join(final, 'node_modules', packageName, typeof manifest.bin === 'string' ? manifest.bin : manifest.bin[name]);
  };
  if (await access(path.join(final, '.complete')).then(() => true, () => false)) return entry();
  const temp = await ownedPath(root, `runtimes/package-managers/${name}@${version}.tmp-${randomUUID()}`);
  await mkdir(temp, { recursive: true, mode: 0o700 });
  try {
    await writeFile(path.join(temp, 'package.json'), '{"private":true}', { flag: 'wx', mode: 0o600 });
    await config.withNpmrc(temp, () => runInstaller(node.nodePath, [node.npmCliPath, 'install', '--ignore-scripts', '--no-save', `${packageName}@${version}`],
      { cwd: temp, env: config.env(temp, node.nodePath), signal }));
    const marker = await open(path.join(temp, '.complete'), 'wx', 0o600); await marker.close();
    await rm(final, { recursive: true, force: true });
    // Another Runner process may have finished the same version first: its complete copy is as good as ours.
    await rename(temp, final).catch(async error => { if (!await access(path.join(final, '.complete')).then(() => true, () => false)) throw error; });
  } finally { await rm(temp, { recursive: true, force: true }); }
  return entry();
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
