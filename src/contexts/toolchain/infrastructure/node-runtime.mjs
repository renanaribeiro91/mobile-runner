import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';
import { readFile, lstat, access, mkdir, mkdtemp, open, unlink, realpath, rm, readdir } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { toolFailure } from '../../../shared/process/tool-failure.mjs';
import { constants } from 'node:fs';
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { dataDir } from '../../../shared/files/paths.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';
import { openDownload, readText } from '../../../shared/process/http-download.mjs';
import { downloadVerified, downloadFailure as nodeDownloadFailure } from '../../../shared/process/download-verified.mjs';
import { extractArchive } from '../../../shared/process/safe-extract.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { GUI_PATH_DIRS } from './toolchains.mjs';
import { caFile } from './corporate-ca.mjs';

const exec = promisify(execFile);
const numeric = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;
export function selectNodeVersion(requested, index) {
  const match = numeric.exec(requested.trim());
  requireCondition(match, 'NODE_VERSION_UNRESOLVED');
  if (match[3] !== undefined) return `${Number(match[1])}.${Number(match[2])}.${Number(match[3])}`;
  requireCondition(Array.isArray(index), 'NODE_VERSION_UNRESOLVED');
  const candidates = index.map(entry => numeric.exec(entry.version ?? '')).filter(item => item && item[2] !== undefined && item[3] !== undefined &&
    Number(item[1]) === Number(match[1]) && (match[2] === undefined || Number(item[2]) === Number(match[2])));
  candidates.sort((a, b) => Number(b[2]) - Number(a[2]) || Number(b[3]) - Number(a[3]));
  requireCondition(candidates.length, 'NODE_VERSION_UNRESOLVED');
  return `${Number(candidates[0][1])}.${Number(candidates[0][2])}.${Number(candidates[0][3])}`;
}

export async function cachedIndex(runtimeDir, env, corporateCaFile) {
  const filename = path.join(runtimeDir, 'index.json');
  try {
    const info = await lstat(filename);
    requireCondition(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'NODE_VERSION_UNRESOLVED');
    if (Date.now() - info.mtimeMs < 86400000) return JSON.parse(await readFile(filename, 'utf8'));
  }
  catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  let index;
  try {
    const response = await openDownload('https://nodejs.org/dist/index.json', { env, corporateCaFile, signal: AbortSignal.timeout(10000) });
    const chunks = []; let size = 0;
    for await (const chunk of response) { size += chunk.length; requireCondition(size <= 8 * 1024 * 1024, 'NODE_VERSION_UNRESOLVED'); chunks.push(chunk); }
    index = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch { throw new RunnerError('NODE_VERSION_UNRESOLVED'); }
  requireCondition(Array.isArray(index), 'NODE_VERSION_UNRESOLVED');
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  requireCondition(await realpath(runtimeDir) === path.resolve(runtimeDir), 'NODE_VERSION_UNRESOLVED');
  const temporary = path.join(runtimeDir, `index-${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(index)); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, filename);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return index;
}

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
/** Corporate mirror of nodejs.org/dist (an internal artifact server), by the same variables nvm and fnm honor. */
export function nodeMirror(env = process.env, allowLoopbackHttp = false) {
  const raw = (env.NODEJS_ORG_MIRROR || env.NVM_NODEJS_ORG_MIRROR || '').trim();
  if (!raw) return null;
  let url;
  try { url = new URL(raw.endsWith('/') ? raw : `${raw}/`); } catch { throw new RunnerError('NODE_DOWNLOAD_BLOCKED', { reason: 'mirror' }); }
  const loopback = allowLoopbackHttp && url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
  requireCondition((url.protocol === 'https:' || loopback) && !url.username && !url.password && !url.search && !url.hash, 'NODE_DOWNLOAD_BLOCKED', { reason: 'mirror' });
  return url;
}

const downloadFailure = error => nodeDownloadFailure(error, 'NODE_DOWNLOAD_BLOCKED');

// Download is explicit; resolution never installs a runtime as a side effect.
// SHASUMS256.txt always comes from nodejs.org (independent of the mirror) unless MR_NODE_MIRROR_TRUST_CHECKSUMS=1 and nodejs.org is unreachable.
export async function downloadNodeArchive(version, { runtimeDir = path.join(dataDir, 'runtimes'), env = process.env, corporateCaFile, signal, baseUrl = 'https://nodejs.org/dist/', platform = process.platform, arch = process.arch, allowLoopbackHttp = false, onProgress, retryDelayMs = 500 } = {}) {
  requireCondition(/^\d+\.\d+\.\d+$/.test(version) && inside(path.resolve(dataDir), path.resolve(runtimeDir)), 'NODE_VERSION_UNRESOLVED');
  requireCondition(['darwin', 'linux', 'win32'].includes(platform) && ['x64', 'arm64'].includes(arch) && !(platform === 'win32' && arch !== 'x64'), 'PLATFORM_UNSUPPORTED');
  const base = new URL(baseUrl);
  requireCondition((base.origin === 'https://nodejs.org' && base.pathname === '/dist/' && !base.search && !base.hash && !base.username && !base.password) || (allowLoopbackHttp && base.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(base.hostname)), 'TOOLCHAIN_INSTALL_FAILED');
  const mirror = nodeMirror(env, allowLoopbackHttp);
  const filename = `node-v${version}-${platform === 'win32' ? 'win' : platform}-${arch}.${platform === 'win32' ? 'zip' : 'tar.gz'}`;
  const requestOptions = { env, corporateCaFile, signal, allowLoopbackHttp };
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  requireCondition(await realpath(runtimeDir) === path.resolve(runtimeDir), 'TOOLCHAIN_INSTALL_FAILED');
  const temp = await ownedPath(runtimeDir, `node-${randomUUID()}.part`);
  try {
    const sumsUrl = root => new URL(`v${version}/SHASUMS256.txt`, root).href;
    let checksum;
    try { checksum = await readText(await openDownload(sumsUrl(base), requestOptions), 1024 * 1024); }
    catch (error) {
      if (!mirror || env.MR_NODE_MIRROR_TRUST_CHECKSUMS !== '1' || signal?.aborted) throw error;
      checksum = await readText(await openDownload(sumsUrl(mirror), requestOptions), 1024 * 1024);
    }
    const matches = checksum.split(/\r?\n/).map(line => /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line)).filter(match => match && match[2] === filename);
    requireCondition(matches.length === 1, 'TOOLCHAIN_INSTALL_FAILED');
    const archiveUrl = new URL(`v${version}/${filename}`, mirror ?? base).href;
    await downloadVerified(archiveUrl, { destination: temp, expectedHex: matches[0][1], maxBytes: MAX_ARCHIVE_BYTES, requestOptions, onProgress, signal, retryDelayMs,
      failureCodes: { interrupted: 'NODE_DOWNLOAD_INTERRUPTED', checksum: 'NODE_CHECKSUM_MISMATCH' } });
    return { archivePath: temp, filename, version };
  } catch (error) {
    await unlink(temp).catch(failure => { if (failure.code !== 'ENOENT') throw failure; });
    // Hitting the overall install deadline means the network was too slow, not that the user cancelled.
    if (signal?.aborted) throw new RunnerError(signal.reason?.name === 'TimeoutError' ? 'NODE_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED');
    throw downloadFailure(error);
  }
}

export async function installNodeRuntime(requested, options = {}) {
  const runtimeDir = options.runtimeDir ?? path.join(dataDir, 'runtimes');
  const platform = options.platform ?? process.platform, arch = options.arch ?? process.arch;
  const corporateCaFile = options.corporateCaFile ?? await caFile();
  // A project may ask for a major or minor only: the newest published match is what gets installed.
  const version = /^\d+\.\d+\.\d+$/.test(requested) ? requested : selectNodeVersion(requested, await (options.indexProvider ?? cachedIndex)(runtimeDir, options.env ?? process.env, corporateCaFile));
  const downloaded = await downloadNodeArchive(version, { ...options, corporateCaFile });
  let temporary;
  try {
    const prefix = `node-v${version}-${platform === 'win32' ? 'win' : platform}-${arch}`;
    temporary = await mkdtemp(path.join(runtimeDir, 'extract-'));
    await extractArchive(downloaded.archivePath, temporary, { allowedName: name => name === prefix || name.startsWith(`${prefix}/`), onProgress: options.onProgress, signal: options.signal });
    const extracted = path.join(temporary, prefix);
    const nodePath = platform === 'win32' ? path.join(extracted, 'node.exe') : path.join(extracted, 'bin/node');
    const npm = platform === 'win32' ? path.join(extracted, 'node_modules/npm/bin/npm-cli.js') : path.join(extracted, 'lib/node_modules/npm/bin/npm-cli.js');
    await access(npm); await access(nodePath, platform === 'win32' ? constants.F_OK : constants.X_OK);
    // The first launch of a freshly extracted binary is scanned by macOS (about 2.4 s measured, 0.02 s after): wait for the answer, cancelling stays with the signal.
    const output = await exec(nodePath, ['--version'], { signal: options.signal });
    requireCondition(output.stdout.trim() === `v${version}`, 'TOOLCHAIN_INSTALL_FAILED');
    const destination = await ownedPath(runtimeDir, `v${version}`);
    const lock = await ownedPath(runtimeDir, `v${version}.lock`);
    let handle;
    try { handle = await open(lock, 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') throw new RunnerError('RUNNER_BUSY'); throw error; }
    try {
      try { await lstat(destination); throw new RunnerError('RUNNER_BUSY'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await rename(extracted, destination);
    } finally { await handle.close(); await unlink(lock); }
    try { options.onProgress?.({ step: 'done' }); } catch {}
    return { version, nodePath: platform === 'win32' ? path.join(destination, 'node.exe') : path.join(destination, 'bin/node'), npmCliPath: platform === 'win32' ? path.join(destination, 'node_modules/npm/bin/npm-cli.js') : path.join(destination, 'lib/node_modules/npm/bin/npm-cli.js') };
  } catch (error) {
    throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar o Node');
  } finally {
    await unlink(downloaded.archivePath).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}

export async function resolveNode(repoWorkspace, manifest, { runtimeDir = path.join(dataDir, 'runtimes'), env = process.env, corporateCaFile, indexProvider = cachedIndex } = {}) {
  requireCondition(inside(path.resolve(dataDir), path.resolve(runtimeDir)), 'NODE_VERSION_UNRESOLVED');
  let requested, engineOperator;
  const fixed = manifest.nodeVersionSource?.kind === 'fixed';
  const versionFile = fixed || manifest.nodeVersionSource?.kind === 'engine' ? null : manifest.nodeVersionSource?.kind === 'node-version' ? '.node-version' : '.nvmrc';
  // A version fixed by the project contract is the explicit declaration: it wins over .nvmrc and engines.
  if (fixed) requested = manifest.nodeVersionSource.version;
  if (versionFile) {
    try { requested = (await readFile(path.join(repoWorkspace, versionFile), 'utf8')).trim(); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (requested === undefined) {
    let pkg;
    try { pkg = JSON.parse(await readFile(path.join(repoWorkspace, 'package.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const engine = pkg?.engines?.node;
    if (engine !== undefined) {
      const match = /^(>=|\^|~)?\s*(\d+(?:\.\d+){0,2})$/.exec(engine.trim());
      requireCondition(match, 'NODE_VERSION_UNRESOLVED'); engineOperator = match[1]; requested = match[2];
    } else requested = manifest.nodeVersionSource?.version;
  }
  requireCondition(typeof requested === 'string' && numeric.test(requested.trim()), 'NODE_VERSION_UNRESOLVED');
  const full = numeric.exec(requested.trim());
  const home = env.HOME ?? os.homedir();
  // GUI launches (Finder/Dock) do not inherit NVM_DIR from the shell profile.
  const managers = [
    [runtimeDir, version => `v${version}`],
    ...(env.FNM_DIR ? [[path.join(env.FNM_DIR, 'node-versions'), version => path.join(`v${version}`, 'installation')]] : []),
    [path.join(env.NVM_DIR || path.join(home, '.nvm'), 'versions', 'node'), version => `v${version}`],
    [path.join(home, '.volta', 'tools', 'image', 'node'), version => version],
  ];
  // A Node installed by IT (pkg/msi/brew) is on PATH and in no version manager's directory: count it as one more location.
  // Apps opened from the Dock get a minimal PATH: also look where IT installers and Homebrew put node.
  const systemNode = await resolveBinary('node', { env }).catch(() => resolveBinary('node', { env: { PATH: '' }, extraDirs: GUI_PATH_DIRS })).then(realpath, () => null);
  if (systemNode) {
    const systemRoot = process.platform === 'win32' ? path.dirname(systemNode) : path.dirname(path.dirname(systemNode));
    managers.push([path.dirname(systemRoot), () => path.basename(systemRoot)]);
  }
  // A runtime counts only when its binaries exist and answer with the expected version.
  async function installedRuntime(version) {
    for (const [dir, entry] of managers) {
      const location = path.join(dir, entry(version));
      const nodePath = process.platform === 'win32' ? path.join(location, 'node.exe') : path.join(location, 'bin', 'node');
      const npmCliPath = process.platform === 'win32' ? path.join(location, 'node_modules/npm/bin/npm-cli.js') : path.join(location, 'lib/node_modules/npm/bin/npm-cli.js');
      try {
        await access(nodePath, process.platform === 'win32' ? constants.F_OK : constants.X_OK); await access(npmCliPath);
        // A runtime just copied is scanned on its first run (2.4 s measured with Gatekeeper, 0.02 s after): the limit is
        // only a guard against a hung binary, never the wait, so a slow scan cannot fall through to the host Node.
        const { stdout } = await exec(nodePath, ['--version'], { timeout: 30000, env: { ...windowsChildEnv(), PATH: env.PATH ?? '' } });
        if (stdout.trim() === `v${version}`) return { version, nodePath, npmCliPath };
      } catch { /* Try another installed runtime. */ }
    }
    return null;
  }
  const installedVersions = new Set();
  for (const [dir] of managers) {
    try { for (const name of await readdir(dir)) if (/^v?\d+\.\d+\.\d+$/.test(name)) installedVersions.add(name.replace(/^v/, '')); }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  if (systemNode) {
    const { stdout } = await exec(systemNode, ['--version'], { timeout: 5000, env: { ...windowsChildEnv(), PATH: env.PATH ?? '' } }).catch(() => ({ stdout: '' }));
    if (/^v\d+\.\d+\.\d+$/.test(stdout.trim())) installedVersions.add(stdout.trim().slice(1));
  }
  const newestFirst = versions => versions.map(version => ({ version, parts: version.split('.').map(Number) }))
    .sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
  if (engineOperator) {
    const minimum = requested.split('.').map(Number);
    const [major, minor = 0, patch = 0] = minimum;
    const satisfies = ({ parts: [a, b, c] }) => {
      const atLeast = a > major || (a === major && (b > minor || (b === minor && c >= patch)));
      if (!atLeast || engineOperator === '>=') return atLeast;
      if (engineOperator === '~') return a === major && (minimum.length === 1 || b === minor);
      return major > 0 ? a === major : minimum.length === 1 ? a === 0 : minor > 0 ? a === 0 && b === minor
        : minimum.length === 2 ? a === 0 && b === 0 : a === 0 && b === 0 && c === patch;
    };
    for (const { version } of newestFirst([...installedVersions]).filter(satisfies)) { const runtime = await installedRuntime(version); if (runtime) return runtime; }
    // Nothing installed satisfies the range: name the newest published release that does (LTS first), so the Runner installs it.
    let published;
    try { published = await indexProvider(runtimeDir, env, corporateCaFile ?? await caFile()); }
    catch { throw new RunnerError('NODE_RUNTIME_MISSING', { version: `${engineOperator}${requested}` }); }
    const offered = (Array.isArray(published) ? published : []).filter(entry => /^v\d+\.\d+\.\d+$/.test(entry.version ?? ''))
      .map(entry => ({ version: entry.version.slice(1), lts: Boolean(entry.lts) })).map(entry => ({ ...entry, parts: entry.version.split('.').map(Number) })).filter(satisfies);
    const best = newestFirst(offered.filter(entry => entry.lts).map(entry => entry.version))[0] ?? newestFirst(offered.map(entry => entry.version))[0];
    throw new RunnerError('NODE_RUNTIME_MISSING', { version: best?.version ?? `${engineOperator}${requested}` });
  }
  if (full[3] !== undefined) {
    const version = selectNodeVersion(requested, null);
    return await installedRuntime(version) ?? (() => { throw new RunnerError('NODE_RUNTIME_MISSING', { version }); })();
  }
  // A partial request (e.g. "20.19", "22") takes the newest working installed match, so plan and start pick the same
  // runtime whether or not the published index is cached; the index only names what to install when nothing local works.
  const [, wantMajor, wantMinor] = full;
  const matching = newestFirst([...installedVersions]).filter(({ parts: [a, b] }) => a === Number(wantMajor) && (wantMinor === undefined || b === Number(wantMinor)));
  for (const { version } of matching) { const runtime = await installedRuntime(version); if (runtime) return runtime; }
  let index;
  try { index = await indexProvider(runtimeDir, env, corporateCaFile ?? await caFile()); }
  catch { throw new RunnerError('NODE_RUNTIME_MISSING', { version: requested.trim() }); }
  throw new RunnerError('NODE_RUNTIME_MISSING', { version: selectNodeVersion(requested, index) });
}
