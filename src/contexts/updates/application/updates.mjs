// @ts-check
// Updates come from version tags (vX.Y.Z) of the product's repository; the app is rebuilt locally.
import { readFileSync } from 'node:fs';
import { execFile } from '../../../shared/process/child.mjs';
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from '../../../shared/files/raw-fs.mjs';
import path from 'node:path';
import { promisify } from 'node:util';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { signApp } from '../infrastructure/code-signing.mjs';
import { sizeOf } from '../../../shared/files/disk-size.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { runIdle } from '../../../shared/process/run-idle.mjs';

const exec = promisify(execFile);
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const NETWORK = /could not resolve|unable to access|connection (refused|reset|timed out)|timed out|network is unreachable|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|E407|UNABLE_TO_GET_ISSUER|SELF_SIGNED|certificate/i;
const AUTH = /authentication failed|could not read username|permission denied|E401|E403|403 forbidden|401 unauthorized/i;
const MINUTE = 60_000;
/** A download is stuck after this long without git writing its progress (never less than the old 5-minute limit). */
const DOWNLOAD_IDLE_MS = 5 * MINUTE;
const preparing = new Set();

/** Strict X.Y.Z comparison (numeric per part); throws on anything else. */
export function compareVersions(a, b) {
  const left = parseVersion(a), right = parseVersion(b);
  for (let index = 0; index < 3; index++) if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  return 0;
}
function parseVersion(value) {
  const match = VERSION.exec(String(value ?? ''));
  if (!match) throw new RunnerError('UPDATE_VERSION_INVALID', { value: String(value).slice(0, 40) });
  return match.slice(1).map(Number);
}

// Credentials never leave this module: user:password@ in URLs is masked before anything is written.
const redact = text => String(text ?? '').replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, '$1***@');
export const stripCredentials = url => { try { const parsed = new URL(url); parsed.username = ''; parsed.password = ''; return parsed.href; } catch { return url; } };

export async function readInstall(root = dataDir) {
  try { return JSON.parse(await readFile(path.join(root, 'install.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw new RunnerError('UPDATE_INSTALL_INVALID'); }
}
async function writeInstall(root, install) {
  const temporary = path.join(root, `install.json.${process.pid}.tmp`);
  await writeFile(temporary, `${JSON.stringify(install, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path.join(root, 'install.json'));
}

async function tool(name, install) {
  try { return await resolveBinary(name, { extraDirs: install?.nodeBin ? [install.nodeBin] : [] }); }
  catch { throw new RunnerError('UPDATE_TOOLCHAIN_MISSING', { tool: name }); }
}
const toolEnv = install => ({ ...process.env, GIT_TERMINAL_PROMPT: '0',
  PATH: [install?.nodeBin, process.env.PATH].filter(Boolean).join(path.delimiter) });

/**
 * Default Git runner: shell-less, never prompts (a missing credential fails instead of hanging).
 * @param {string[]} args
 * @param {{ install?: any, signal?: AbortSignal, timeout?: number, idleMs?: number }} [options]
 */
export async function defaultGit(args, { install, signal, timeout = MINUTE, idleMs } = {}) {
  try {
    // A download (`idleMs`) has no total limit while git reports progress; a quick question keeps its short one.
    if (idleMs) return (await runIdle(await tool('git', install), args, { signal, idleMs, env: toolEnv(install) })).stdout;
    const { stdout } = await exec(await tool('git', install), args, { encoding: 'utf8', shell: false, signal, timeout, maxBuffer: 16 * 1024 * 1024, env: toolEnv(install) });
    return stdout;
  } catch (error) {
    if (error instanceof RunnerError) throw error;
    const output = `${error.stderr ?? ''}\n${error.message ?? ''}`;
    throw new RunnerError(AUTH.test(output) ? 'UPDATE_GIT_AUTH_FAILED' : NETWORK.test(output) || error.killed ? 'UPDATE_NETWORK_UNREACHABLE' : 'UPDATE_GIT_FAILED',
      { cause: 'git', message: redact(output).trim().split('\n').slice(-3).join('\n') });
  }
}

/** Where versions are published: the product's own repository, so an install follows it wherever its folder was cloned from (another remote, one off the network). */
export const UPDATE_SOURCE = (() => {
  try { return JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')).repository?.url || 'origin'; } catch { return 'origin'; }
})();

/** A test or a private mirror names another source in the install record; everyone else follows the product's repository. @param {any} install */
const sourceOf = install => (typeof install?.updateSource === 'string' && install.updateSource) || UPDATE_SOURCE;

/**
 * Latest vX.Y.Z tag on the product's repository, with its annotation as release notes.
 * @param {{ install?: any, git?: typeof defaultGit }} [options]
 */
export async function checkForUpdate({ install, git = defaultGit } = {}) {
  if (!install?.sourceDir || !install.installedVersion) throw new RunnerError('UPDATE_NOT_INSTALLED');
  const current = install.installedVersion;
  const refs = await git(['-C', install.sourceDir, 'ls-remote', '--tags', '--refs', sourceOf(install), 'refs/tags/v*'], { install });
  const versions = refs.split('\n').map(line => line.split('refs/tags/v')[1]?.trim()).filter(value => VERSION.test(value ?? ''));
  const latest = versions.sort(compareVersions).at(-1) ?? current;
  const available = compareVersions(latest, current) > 0;
  let notes = '';
  if (available) {
    await git(['-C', install.sourceDir, 'fetch', '--quiet', '--no-tags', sourceOf(install), `+refs/tags/v${latest}:refs/tags/v${latest}`], { install });
    notes = (await git(['-C', install.sourceDir, 'tag', '-l', '--format=%(contents)', `v${latest}`], { install })).trim();
  }
  return { current, latest, notes, available };
}

/**
 * Points every "resolved" tarball of a lockfile at `registry`. npm's --replace-registry-host swaps only the
 * host, so a lockfile resolved through a path-prefixed mirror (e.g. /repository/<name>/) would 404 elsewhere.
 * Integrity hashes are kept: the tarballs are the same, only where they are downloaded from changes.
 */
export async function retargetLockfile(lockPath, registry) {
  const base = new URL(registry).href.replace(/\/$/, '');
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const at = typeof entry.resolved === 'string' && key.includes('node_modules/') ? entry.resolved.indexOf(`/${name}/-/`) : -1;
    if (at >= 0) entry.resolved = base + entry.resolved.slice(at);
  }
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
}

/** Real build: locked install + vite build + electron-builder --dir (no publish) + the local signing identity. */
export async function buildApp({ sourceDir, install, signal, onProgress, logFile, env = process.env, sign = signApp }) {
  if (process.platform === 'darwin') {
    try { await exec('/usr/bin/xcode-select', ['-p'], { shell: false, timeout: 10_000 }); }
    catch { throw new RunnerError('UPDATE_TOOLCHAIN_MISSING', { tool: 'xcode-clt' }); }
  }
  const npm = await tool('npm', install), node = await tool('node', install);
  // MR_NPM_REGISTRY: install from another registry (e.g. a mirror when the default one is unreachable).
  const registry = env.MR_NPM_REGISTRY ? ['--registry', env.MR_NPM_REGISTRY] : [];
  if (env.MR_NPM_REGISTRY) await retargetLockfile(path.join(sourceDir, 'package-lock.json'), env.MR_NPM_REGISTRY);
  const run = async (file, args, timeout, failure) => {
    try {
      const result = await exec(file, args, { cwd: sourceDir, encoding: 'utf8', shell: false, signal, timeout, maxBuffer: 64 * 1024 * 1024,
        env: { ...toolEnv(install), CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
      await writeFile(logFile, redact(`$ ${path.basename(file)} ${args.join(' ')}\n${result.stdout}${result.stderr}`), { flag: 'a' });
    } catch (error) {
      const output = `${error.stdout ?? ''}${error.stderr ?? ''}\n${error.message ?? ''}`;
      await writeFile(logFile, redact(`$ ${path.basename(file)} ${args.join(' ')}\n${output}`), { flag: 'a' });
      throw new RunnerError(failure === 'dependencies' && (NETWORK.test(output) || AUTH.test(output)) ? 'UPDATE_NETWORK_UNREACHABLE' : 'UPDATE_BUILD_FAILED',
        { step: failure, cause: failure === 'dependencies' ? 'registry' : 'build', log: logFile });
    }
  };
  onProgress?.({ step: 'dependencies' });
  await run(npm, ['ci', '--no-audit', '--no-fund', ...registry], 20 * MINUTE, 'dependencies');
  onProgress?.({ step: 'build' });
  await run(npm, ['run', 'build'], 10 * MINUTE, 'build');
  const builder = path.join(sourceDir, 'node_modules', 'electron-builder', 'cli.js');
  await run(node, [builder, '--dir', '--mac', process.arch === 'arm64' ? '--arm64' : '--x64', '--publish', 'never', '-c.mac.identity=-'], 15 * MINUTE, 'build');
  for (const folder of await readdir(path.join(sourceDir, 'release'))) {
    const apps = (await readdir(path.join(sourceDir, 'release', folder)).catch(() => [])).filter(name => name.endsWith('.app'));
    if (!apps.length) continue;
    const app = path.join(sourceDir, 'release', folder, apps[0]);
    if (process.platform === 'darwin') {
      const { identity, reason } = await sign(app);
      if (identity === 'adhoc') await writeFile(logFile, `Assinatura local indisponível, o app segue com a assinatura temporária: ${reason}\n`, { flag: 'a' });
    }
    return app;
  }
  throw new RunnerError('UPDATE_BUILD_FAILED', { step: 'build', cause: 'app-missing', log: logFile });
}

/**
 * Builds version `version` in <root>/updates/<version>/ from a clean clone of its tag.
 * The installed app is never touched here; a failure leaves the current version as it is.
 */
export async function prepareUpdate({ install, version, signal, onProgress, git = defaultGit, build = buildApp, root = dataDir }) {
  if (!install?.sourceDir) throw new RunnerError('UPDATE_NOT_INSTALLED');
  parseVersion(version);
  if (preparing.has(version)) throw new RunnerError('UPDATE_BUSY');
  preparing.add(version);
  const directory = path.join(root, 'updates', version);
  try {
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true, mode: 0o700 });
    onProgress?.({ step: 'download' });
    const tag = `v${version}`;
    await git(['-C', install.sourceDir, 'fetch', '--progress', '--no-tags', sourceOf(install), `+refs/tags/${tag}:refs/tags/${tag}`], { install, signal, idleMs: DOWNLOAD_IDLE_MS });
    const sourceDir = path.join(directory, 'source');
    await git(['clone', '--progress', '--depth', '1', '--branch', tag, '--', `file://${install.sourceDir}`, sourceDir], { install, signal, idleMs: DOWNLOAD_IDLE_MS });
    const app = await build({ sourceDir, install, signal, onProgress, logFile: path.join(directory, 'build.log') });
    const preparedApp = path.join(directory, path.basename(app));
    await unlist(app);
    await rename(app, preparedApp);
    await unlist(preparedApp);
    // The clone and node_modules are only build inputs: drop them so a prepared update costs one .app on disk.
    await rm(sourceDir, { recursive: true, force: true });
    await writeFile(path.join(directory, 'prepared.json'), `${JSON.stringify({ version, app: preparedApp, preparedAt: new Date().toISOString() }, null, 2)}\n`);
    onProgress?.({ step: 'ready' });
    return { version, preparedApp };
  } catch (error) {
    // Keep build.log for diagnosis; the half-built tree is useless.
    await rm(path.join(directory, 'source'), { recursive: true, force: true }).catch(() => {});
    if (signal?.aborted && !(error instanceof RunnerError)) throw new RunnerError('UPDATE_CANCELLED');
    throw error;
  } finally { preparing.delete(version); }
}

async function move(from, to) {
  try { await rename(from, to); }
  catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true, verbatimSymlinks: true });
    await rm(from, { recursive: true, force: true });
  }
}
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
// A kept or prepared bundle is not an installed app: macOS must not list it beside the one in Applications.
const unlist = app => process.platform === 'darwin' ? exec(LSREGISTER, ['-u', app], { timeout: 30000 }).catch(() => {}) : undefined;
let applying = false;
const LEFTOVER = /\.(?:discard-\d+|swap)$/;
/** Tells which names in `previous/` an update left: bundles set aside (`.discard-*`, `.swap`) and the copy older versions kept under the app's own name. */
export async function leftoverMatcher(root = dataDir) {
  const appPath = (await readInstall(root).catch(() => null))?.appPath;
  return name => LEFTOVER.test(name) || (Boolean(appPath) && name === path.basename(appPath));
}

/** What an update left: the hidden bundles beside the installed app (`.Name.app.swap`, `.Name.app.*.discard-*`) and everything older versions left in `previous/`. */
async function leftovers(root) {
  const appPath = (await readInstall(root).catch(() => null))?.appPath, previous = path.join(root, 'previous'), matches = await leftoverMatcher(root);
  const found = (await readdir(previous).catch(() => [])).filter(matches).map(name => ({ name, target: path.join(previous, name) }));
  if (!appPath) return found;
  const prefix = `.${path.basename(appPath)}.`, folder = path.dirname(appPath);
  return [...found, ...(await readdir(folder).catch(() => [])).filter(name => name.startsWith(prefix) && LEFTOVER.test(name)).map(name => ({ name, target: path.join(folder, name) }))];
}

/** Removes what an update left (see leftovers). What the system refuses to remove comes back with its error code. Entries younger than `minAgeMs` are skipped: an update may still be using them. */
export async function sweepPrevious({ root = dataDir, dryRun = false, minAgeMs = 0, remove = rm } = {}) {
  const result = { bytes: 0, leftBytes: 0, left: [] };
  // A rename keeps the bundle's old mtime: during a swap the age check cannot tell the parked app from a leftover.
  if (applying) return result;
  for (const { name, target } of await leftovers(root)) {
    // The app parked beside the installed one (`.Name.app.swap`) is never swept: an update may park the running app there at any moment.
    // The next update renames it to a `.discard-*`. A `.swap` left in `previous/` by older versions is no longer used and goes.
    if (name.startsWith('.') && name.endsWith('.swap')) continue;
    const found = await lstat(target).catch(() => null);
    if (!found || (minAgeMs > 0 && Date.now() - found.mtimeMs < minAgeMs)) continue;
    const bytes = await sizeOf(target);
    if (dryRun) { result.bytes += bytes; continue; }
    try { await remove(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); result.bytes += bytes; }
    catch (error) { result.leftBytes += await sizeOf(target); result.left.push({ name, code: error.code ?? 'UNKNOWN' }); }
  }
  return result;
}

// Deleting a bundle can take minutes (tens of thousands of files, endpoint scanners): it is renamed in place, which is
// instant on any volume, and the core's background cleanup removes it.
let discarded = 0;
async function discard(target) {
  if (!(await lstat(target).catch(() => null))) return;
  // Two bundles may be set aside in the same millisecond (a stale `.swap`, then the app just parked): the counter keeps the names apart.
  const aside = `${target}.discard-${Date.now()}${String(++discarded).padStart(4, '0')}`;
  await rename(target, aside);
  return aside;
}

// Every step is a rename inside the app's own folder (one volume): the target is either the old or the new bundle, and
// a failure on the last rename puts the old bundle back. Only bringing the prepared bundle in may copy across volumes.
async function swapIn({ install, incoming }) {
  const target = install.appPath;
  const beside = suffix => path.join(path.dirname(target), `.${path.basename(target)}.${suffix}`);
  const staged = beside('incoming'), parked = beside('swap');
  await discard(staged);
  await move(incoming, staged);
  await discard(parked);
  await rename(target, parked);
  try { await rename(staged, target); }
  catch (error) { await rename(parked, target); throw new RunnerError('UPDATE_APPLY_FAILED', { reason: error.code }); }
  void unlist(await discard(parked));
}

const applyFailed = error => { throw error instanceof RunnerError ? error : new RunnerError('UPDATE_APPLY_FAILED', { reason: error?.code }); };

/** Replaces the installed app with a prepared one; refuses while a session runs. */
export async function applyUpdate({ preparedApp, install, running = false, root = dataDir }) {
  if (running) throw new RunnerError('UPDATE_SESSION_RUNNING');
  if (!install?.appPath) throw new RunnerError('UPDATE_NOT_INSTALLED');
  if (!preparedApp) throw new RunnerError('UPDATE_NOT_PREPARED');
  const prepared = JSON.parse(await readFile(path.join(path.dirname(preparedApp), 'prepared.json'), 'utf8').catch(() => '{}'));
  if (prepared.app !== preparedApp || !(await stat(preparedApp).catch(() => null))?.isDirectory()) throw new RunnerError('UPDATE_NOT_PREPARED');
  applying = true;
  try { await swapIn({ install, incoming: preparedApp }).catch(applyFailed); }
  finally { applying = false; }
  const { previousVersion: _kept, ...current } = install;
  const next = { ...current, installedVersion: prepared.version, installedAt: new Date().toISOString() };
  await writeInstall(root, next);
  await rm(path.dirname(preparedApp), { recursive: true, force: true }).catch(() => {});
  return { installedVersion: next.installedVersion, appPath: install.appPath };
}

/** The same version is already being prepared: asking again starts nothing, so the window never sees a second preparation fail as busy. @param {{ version?: string, step?: string }} state @param {string} version */
export const preparingNow = (state, version) => state.version === version && !['idle', 'ready', 'failed', 'applied'].includes(state.step ?? 'idle');
