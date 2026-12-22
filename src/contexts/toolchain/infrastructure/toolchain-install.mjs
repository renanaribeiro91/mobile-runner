import { constants, existsSync } from 'node:fs';
import { toolFailure } from '../../../shared/process/tool-failure.mjs';
import { access, chmod, cp, lstat, mkdir, readdir, mkdtemp, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { execFile, spawn } from '../../../shared/process/child.mjs';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import path from 'node:path';
import { dataDir } from '../../../shared/files/paths.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';
import { openDownload, readText } from '../../../shared/process/http-download.mjs';
import { downloadVerified, downloadFailure } from '../../../shared/process/download-verified.mjs';
import { extractArchive } from '../../../shared/process/safe-extract.mjs';
import { resolveBinary, spawnTarget } from '../../../shared/process/resolve-binary.mjs';
import { checkAcceleration } from './acceleration.mjs';
import { XCODE_PROBLEMS, probeXcode, xcodeEnv } from './xcode.mjs';
import { javaProxyOptions, proxyCredentialsIgnored } from '../../../shared/network/system-proxy.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../shared/files/toolchain-locks.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { runIdle } from '../../../shared/process/run-idle.mjs';
import { forgetToolProbes } from './tool-probes.mjs';
import { forgetJdkChoices } from './jdk.mjs';
import { resolveJava } from './java-runtime.mjs';
import { androidSdkPath, hostAvdArchitecture, runnerAvdName } from './android-sdk.mjs';
import { findSdkManager } from './sdkmanager.mjs';
import { JDK_MAJORS, hasIosRuntime, javaBinary, managedAndroidSdk, managedCocoaPodsDir, managedJdkDir, managedJdkHome, managedWdaDir, managedXcbeautifyDir, toolchainRoot } from './toolchains.mjs';
import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';
import { caFile } from './corporate-ca.mjs';
import { javaTrustOptions } from './java-truststore.mjs';

const exec = promisify(execFile);
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const EXTRACT_TIMEOUT_MS = 5 * 60 * 1000;
const ADOPTIUM_API = 'https://api.adoptium.net/v3/assets/latest';
const ANDROID_REPOSITORY = 'https://dl.google.com/android/repository/';
const ANDROID_MANIFEST = 'repository2-3.xml';
const requestContext = async options => ({ env: options.env ?? process.env, corporateCaFile: options.corporateCaFile ?? await caFile() ?? undefined, signal: options.signal, allowLoopbackHttp: options.allowLoopbackHttp === true });

/** A folder the Runner may write: inside `within` (the data folder, or the SDK folder the person already uses and the Runner may change), never beyond it, links included. */
async function ownedRoot(root, within = dataDir) {
  requireCondition(inside(path.resolve(within), path.resolve(root)), 'TOOLCHAIN_INSTALL_FAILED');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const real = await realpath(root);
  requireCondition(real === path.resolve(root) || (within !== dataDir && inside(await realpath(within), real)), 'TOOLCHAIN_INSTALL_FAILED');
}

const cancelledOr = (error, signal) => signal?.aborted
  // Hitting the overall deadline means the network was too slow, not that the user cancelled.
  ? new RunnerError(signal.reason?.name === 'TimeoutError' ? 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED')
  : downloadFailure(error, 'TOOLCHAIN_DOWNLOAD_BLOCKED');

async function fetchText(url, requestOptions, limit = 8 * 1024 * 1024) {
  try { return await readText(await openDownload(url, requestOptions), limit); }
  catch (error) { throw cancelledOr(error, requestOptions.signal); }
}

/**
 * Puts `source` at `destination` without ever leaving it empty: the new folder is first made next to the destination (a copy when `source` is on another disk, which
 * `rename` cannot cross), the existing one is moved aside, the new one takes its place, and only then is the old one deleted; if the swap fails the old one comes back.
 */
export async function swapInFolder(source, destination, { move = rename, copy = cp } = {}) {
  const staged = `${destination}.new-${randomUUID()}`, aside = `${destination}.old-${randomUUID()}`;
  // A swap cut short (the Runner closed mid-install) leaves `.new-*`/`.old-*` beside the folder; installs are serialized by the lock, so they are stale.
  const prefix = `${path.basename(destination)}.`;
  for (const name of await readdir(path.dirname(destination)).catch(() => [])) {
    if (name.startsWith(prefix) && /\.(?:new|old)-[0-9a-f-]{36}$/.test(name)) await rm(path.join(path.dirname(destination), name), { recursive: true, force: true });
  }
  try {
    try { await move(source, staged); }
    catch (error) { if (error.code !== 'EXDEV') throw error; await copy(source, staged, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }); }
    const existed = await lstat(destination).then(() => true, () => false);
    if (existed) await move(destination, aside);
    try { await move(staged, destination); }
    catch (error) { if (existed) await move(aside, destination).catch(() => {}); throw error; }
    await rm(aside, { recursive: true, force: true });
  } finally { await rm(staged, { recursive: true, force: true }); }
}

/** Downloads, verifies and safely extracts one archive, then hands the extracted top-level folder to `place`. */
async function installArchive({ url, expectedHex, algorithm = 'sha256', root, entry, lock, place, options }) {
  const requestOptions = await requestContext(options);
  await ownedRoot(root);
  const archive = await ownedPath(root, `download-${randomUUID()}.part`);
  let extracted;
  try {
    try {
      await downloadVerified(url, { destination: archive, expectedHex, algorithm, maxBytes: MAX_ARCHIVE_BYTES, requestOptions, onProgress: options.onProgress, signal: options.signal, retryDelayMs: options.retryDelayMs ?? 500,
        failureCodes: { interrupted: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED', checksum: 'TOOLCHAIN_CHECKSUM_MISMATCH' } });
    } catch (error) { throw cancelledOr(error, options.signal); }
    extracted = await mkdtemp(path.join(root, 'extract-'));
    await extractArchive(archive, extracted, { allowedName: name => name === entry || name.startsWith(`${entry}/`), onProgress: options.onProgress, signal: options.signal, timeout: EXTRACT_TIMEOUT_MS });
    const lockFile = await ownedPath(root, `${lock}.lock`);
    const handle = await takeToolchainLock(lockFile);
    try { await place(path.join(extracted, entry)); } finally { await releaseToolchainLock(handle, lockFile); }
  } catch (error) {
    throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar ferramenta');
  } finally {
    await unlink(archive).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (extracted) await rm(extracted, { recursive: true, force: true });
  }
}

/** `waiting` means the work continues outside the Runner (Apple's installer): not installed yet. */
export const installStatus = result => result?.pending ? 'waiting' : 'installed';

const done = options => { try { options.onProgress?.({ step: 'done' }); } catch {} };

function adoptiumTarget(platform, arch) {
  const os = { darwin: 'mac', linux: 'linux', win32: 'windows' }[platform], architecture = { x64: 'x64', arm64: 'aarch64' }[arch];
  requireCondition(os && architecture && !(platform === 'win32' && arch !== 'x64'), 'PLATFORM_UNSUPPORTED');
  return { os, architecture };
}

async function javaMajorOf(home, signal) {
  try {
    const { stderr, stdout } = await exec(javaBinary(home), ['-version'], { timeout: 30000, signal, env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '' } });
    return Number(/version "(\d+)/.exec(`${stderr}${stdout}`)?.[1]);
  } catch { return NaN; }
}

/** Installs the newest Temurin JDK of `major` for this computer into dataDir; no-op when that JDK already answers. */
export async function installJdk(major, options = {}) {
  requireCondition(JDK_MAJORS.includes(major), 'TOOLCHAIN_UNSUPPORTED');
  const platform = options.platform ?? process.platform;
  const root = options.root ?? toolchainRoot, destination = managedJdkDir(major, root), home = managedJdkHome(major, platform, root);
  if (await javaMajorOf(home, options.signal) === major) { done(options); return { id: 'jdk', version: String(major), home }; }
  const { os, architecture } = adoptiumTarget(platform, options.arch ?? await hostAvdArchitecture());
  const requestOptions = await requestContext(options);
  const api = new URL(`${options.apiUrl ?? ADOPTIUM_API}/${major}/hotspot`);
  for (const [key, value] of Object.entries({ architecture, image_type: 'jdk', os, vendor: 'eclipse' })) api.searchParams.set(key, value);
  let asset;
  try { [asset] = JSON.parse(await fetchText(api.href, requestOptions)); } catch (error) { throw error instanceof RunnerError ? error : new RunnerError('TOOLCHAIN_INSTALL_FAILED'); }
  const { link, checksum, name } = asset?.binary?.package ?? {}, release = asset?.release_name;
  const official = typeof link === 'string' && (link.startsWith('https://github.com/adoptium/') || (options.allowLoopbackHttp && link.startsWith('http://127.0.0.1/')));
  requireCondition(official && /^[a-f0-9]{64}$/.test(checksum) && /\.(?:tar\.gz|zip)$/.test(name) && /^jdk-[\w.+-]+$/.test(release), 'TOOLCHAIN_INSTALL_FAILED');
  await installArchive({ url: link, expectedHex: checksum, root, entry: release, lock: `jdk-${major}`, options,
    async place(extracted) {
      requireCondition(await javaMajorOf(platform === 'darwin' ? path.join(extracted, 'Contents/Home') : extracted, options.signal) === major, 'TOOLCHAIN_INSTALL_FAILED');
      await swapInFolder(extracted, destination);
    } });
  forgetJdkChoices();
  forgetToolProbes();
  done(options);
  return { id: 'jdk', version: String(major), home };
}

/** The archive of `packagePath` for this host (stable channel first); packages without host fields serve every host. */
function androidArchive(manifest, { platform, arch }, packagePath = 'cmdline-tools;latest') {
  const host = { darwin: 'macosx', linux: 'linux', win32: 'windows' }[platform], hostArch = { x64: 'x64', arm64: 'aarch64' }[arch];
  const blocks = [...manifest.matchAll(new RegExp(`<remotePackage path="${packagePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">([\\s\\S]*?)</remotePackage>`, 'g'))].map(match => match[1]);
  const block = blocks.find(item => /<channelRef ref="channel-0"\/>/.test(item)) ?? blocks[0] ?? '';
  for (const [, archive] of block.matchAll(/<archive>([\s\S]*?)<\/archive>/g)) {
    const field = tag => new RegExp(`<${tag}(?: [^>]*)?>([^<]+)</${tag}>`).exec(archive)?.[1];
    if ((!field('host-os') || field('host-os') === host) && (!field('host-arch') || field('host-arch') === hostArch)) return { file: field('url'), sha1: field('checksum'), size: Number(field('size')) };
  }
  return null;
}

/** Bytes one sdkmanager step will download (packages already installed are skipped by it), from the repository's own sizes; undefined (never a guess) when any is missing. */
async function downloadTotal(packages, options, sdk) {
  const repository = options.repositoryUrl ?? ANDROID_REPOSITORY, host = { platform: options.platform ?? process.platform, arch: options.arch ?? await hostAvdArchitecture() };
  const manifests = new Map();
  try {
    const requestOptions = await requestContext(options);
    let total = 0;
    for (const name of packages) {
      if (existsSync(path.join(sdk, name.replaceAll(';', '/'), 'package.xml'))) continue;
      const manifest = name.startsWith('system-images;') ? `sys-img/${name.split(';')[2]}/sys-img2-3.xml` : options.manifestName ?? ANDROID_MANIFEST;
      if (!manifests.has(manifest)) manifests.set(manifest, await fetchText(new URL(manifest, repository).href, requestOptions));
      const size = androidArchive(manifests.get(manifest), host, name)?.size;
      if (!(size > 0)) return undefined;
      total += size;
    }
    return total || undefined;
  } catch (error) { if (options.signal?.aborted) throw error; return undefined; }
}

const treeBytes = async (directory, keep = () => true) => {
  let total = 0;
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) total += await treeBytes(file, keep);
      else if (keep(entry.name)) total += (await lstat(file).catch(() => null))?.size ?? 0;
    }
  } catch { /* the folder is not there yet */ }
  return total;
};

/** Windows runs the Android tools through cmd.exe and Java: killing the child alone leaves them downloading, so a cancel takes the whole tree. */
export function killTreeOnAbort(child, signal, { platform = process.platform, kill = killTree } = {}) {
  if (platform !== 'win32' || !signal) return () => {};
  // The listener goes when the child ends: its pid may belong to another process by then.
  const onAbort = () => { if (child.pid && child.exitCode === null && child.signalCode === null) void kill(child.pid).catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  const release = () => signal.removeEventListener('abort', onAbort);
  child.once('exit', release);
  return release;
}

/** The CocoaPods gems are stuck after this long without a line from bundler (never less than the old 15-minute limit). */
const BUNDLE_IDLE_MS = 15 * 60 * 1000;
const IDLE_LIMIT_MS = 10 * 60 * 1000;
const DOWNLOAD_BLOCKED = /UnknownHost|SSLHandshake|PKIX|Connection (?:refused|reset)|Connect timed out|Read timed out|SocketTimeoutException|unreachable/i;

/**
 * Runs an installer program. Progress comes from its own percent lines, from the file it says it is downloading or unzipping
 * (sdkmanager prints no percent when piped) and, with `watch`, from the bytes that appear in the folder it downloads into.
 */
/** The bytes in the folder(s) a tool downloads into: sdkmanager uses `.sdk`, `.downloadIntermediates` and `.temp` under the SDK, depending on the step and the version. @param {string | string[]} folders */
/** Only the downloaded archives of a folder (older sdkmanager downloads into `.temp`, where the unzipped copy lives too and must not count twice). */
const archiveBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder, name => /\.zip$/i.test(name))))).reduce((sum, bytes) => sum + bytes, 0);
const watchedBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder)))).reduce((sum, bytes) => sum + bytes, 0);

async function runInstaller(binary, args, { env, signal, onProgress, step, answers, acceptPrompts, idle = false, idleMs = IDLE_LIMIT_MS, watch, activity, totalBytes, pollMs = 1000 }) {
  const baseline = watch ? await watchedBytes(watch) : 0, archiveBaseline = activity ? await archiveBytes(activity) : 0;
  return new Promise((resolve, reject) => {
    const target = spawnTarget(binary, args, { env });
    const child = spawn(target.file, target.args, { ...target.options, env, shell: false, signal, stdio: [answers || acceptPrompts ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let tail = '', promptText = '', lastActivity = Date.now(), idled = false, detail, percent, receivedBytes = watch ? 0 : undefined;
    const report = () => { try { onProgress?.({ step, ...(detail ? { detail } : {}), ...(percent !== undefined ? { percent } : {}), ...(receivedBytes !== undefined ? { receivedBytes } : {}), ...(totalBytes ? { totalBytes } : {}) }); } catch {} };
    // The license prompts are answered as they come, however many the tool asks: no fixed number of answers written ahead.
    const accept = () => {
      const prompt = /\(y\/N\)|\[y\/N\]/gi; let consumed = 0;
      for (let found = prompt.exec(promptText); found; found = prompt.exec(promptText)) { child.stdin?.write('y\n'); consumed = prompt.lastIndex; }
      promptText = promptText.slice(consumed).slice(-32);
    };
    const read = chunk => {
      lastActivity = Date.now();
      tail = (tail + chunk).slice(-4096);
      if (acceptPrompts) { promptText += chunk; accept(); }
      const text = String(chunk), last = [...text.matchAll(/https?:\/\/\S*\/([^/\s]+\.zip)\.\.\.|Unzipping ([^\r\n]+?)\.\.\./g)].at(-1), name = last?.[1] ?? last?.[2];
      const next = [...text.matchAll(/(\d{1,3})(?:\.\d+)?%/g)].at(-1)?.[1];
      if (name !== undefined) detail = name;
      if (next !== undefined && !totalBytes) percent = Math.min(100, Number(next));
      if (name !== undefined || next !== undefined) report();
    };
    // A tick is skipped while the previous walk runs, and none lands after the process has ended.
    // A finished download leaves the folder: what it had counts as done, so the total only grows.
    let last = 0, carried = 0, walking = false, ended = false, lastLive = 0;
    const poll = watch && setInterval(async () => {
      if (walking) return;
      walking = true;
      let bytes = Math.max(0, await watchedBytes(watch) - baseline);
      // The download folder shows nothing for this package: an older sdkmanager downloads into `.temp`; only its archives count.
      if (bytes === 0 && activity) bytes = Math.max(0, await archiveBytes(activity) - archiveBaseline);
      // Folders that only show life (an unzipped copy of what was downloaded) never count toward the progress, only against the idle limit.
      const live = activity ? await watchedBytes(activity) : 0;
      walking = false;
      if (ended) return;
      if (live !== lastLive) { lastLive = live; lastActivity = Date.now(); }
      if (bytes < last) carried += last;
      last = bytes;
      const next = totalBytes ? Math.min(carried + bytes, totalBytes) : carried + bytes;
      if (next === receivedBytes) return;
      lastActivity = Date.now();
      receivedBytes = next;
      if (totalBytes) percent = Math.floor(receivedBytes / totalBytes * 100);
      report();
    }, pollMs);
    // Where progress can be seen (output or bytes arriving) there is no total time limit, only a stall of `idleMs` ends it.
    const watchdog = setInterval(() => {
      if (!idle || Date.now() - lastActivity < idleMs) return;
      idled = true;
      if (process.platform === 'win32' && child.pid) void killTree(child.pid).catch(() => {}); else child.kill();
    }, Math.max(10, Math.min(idleMs, 5000)));
    const stop = () => { ended = true; releaseKill(); clearInterval(watchdog); if (poll) clearInterval(poll); };
    const releaseKill = killTreeOnAbort(child, signal);
    child.stdout.setEncoding('utf8').on('data', read); child.stderr.setEncoding('utf8').on('data', read);
    child.stdin?.on('error', () => {});
    if (answers) child.stdin.end(answers);
    if (watch) { if (totalBytes) percent = 0; report(); }
    child.once('error', error => { stop(); reject(signal?.aborted ? cancelledOr(error, signal) : toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar ferramenta')); });
    child.once('close', code => {
      stop();
      if (code === 0) resolve();
      else if (idled) reject(new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED'));
      else if (!DOWNLOAD_BLOCKED.test(tail)) reject(toolFailure('TOOLCHAIN_INSTALL_FAILED', { stderr: tail }, 'Instalar ferramenta'));
      else reject(new RunnerError(proxyCredentialsIgnored({ ...process.env, ...env }) ? 'TOOLCHAIN_PROXY_CREDENTIALS' : 'TOOLCHAIN_DOWNLOAD_BLOCKED'));
    });
  });
}

/** The minimal environment of an Android command-line tool. */
export function sdkToolEnv({ sdk, javaHome, platform = process.platform, source = process.env, trust = '' }) {
  return { ...windowsChildEnv(platform, source), PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${source.PATH ?? ''}`, JAVA_HOME: javaHome, ANDROID_SDK_ROOT: sdk, HOME: source.HOME ?? '', LANG: 'en_US.UTF-8',
    JAVA_TOOL_OPTIONS: [source.JAVA_TOOL_OPTIONS, javaProxyOptions(source), trust].filter(Boolean).join(' ') };
}

/** Runs an Android command-line tool with the user's explicit license acceptance. */
async function runSdkTool(binary, args, { sdk, javaHome, ...rest }) {
  return runInstaller(binary, args, { env: sdkToolEnv({ sdk, javaHome, trust: await javaTrustOptions({ javaHome }) }), watch: rest.step === 'licenses' ? undefined : ['.sdk', '.downloadIntermediates'].map(name => path.join(sdk, name)), activity: [path.join(sdk, '.temp')], ...rest });
}

export const sdkTool = (sdk, name, platform = process.platform) => path.join(sdk, 'cmdline-tools/latest/bin', platform === 'win32' ? `${name}.bat` : name);

/**
 * The SDK the Runner installs into: the one detection and builds already use. When that folder exists but the Runner cannot write to it, it stops
 * with the reason instead of installing into another SDK, which would leave builds and installs looking at different ones; with none, it uses its own.
 */
export async function installTargetSdk(env = process.env) {
  const sdk = androidSdkPath(env);
  if (!await access(sdk).then(() => true, () => false)) return managedAndroidSdk;
  if (!await access(sdk, constants.W_OK).then(() => true, () => false)) throw new RunnerError('ANDROID_SDK_NOT_WRITABLE', { path: sdk });
  return sdk;
}

export async function sdkJavaHome() {
  const java = await resolveJava({ minMajor: 17 });
  if (java && 'slow' in java && java.slow) throw new RunnerError('JAVA_SLOW');
  if (!java || !('home' in java)) throw new RunnerError('JDK_MISSING');
  return java.home;
}

/**
 * Puts the Command-line Tools in `cmdline-tools/latest` of the SDK, and nothing else of it: the platforms, build-tools and licenses stay as the person has them.
 * Returns the sdkmanager it placed.
 */
export async function installCommandLineTools({ sdk, root = toolchainRoot, ...options }) {
  const requestOptions = await requestContext(options);
  const repository = options.repositoryUrl ?? ANDROID_REPOSITORY;
  const archive = androidArchive(await fetchText(new URL(options.manifestName ?? ANDROID_MANIFEST, repository).href, requestOptions), { platform: options.platform ?? process.platform, arch: options.arch ?? await hostAvdArchitecture() });
  requireCondition(archive && /^[\w.-]+\.zip$/.test(archive.file ?? '') && /^[a-f0-9]{40}$/.test(archive.sha1 ?? ''), 'PLATFORM_UNSUPPORTED');
  await installArchive({ url: new URL(archive.file, repository).href, expectedHex: archive.sha1, algorithm: 'sha1', root, entry: 'cmdline-tools', lock: 'android-sdk', options,
    async place(extracted) {
      await ownedRoot(path.join(sdk, 'cmdline-tools'), sdk);
      await swapInFolder(extracted, path.join(sdk, 'cmdline-tools/latest'));
    } });
  return sdkTool(sdk, 'sdkmanager', options.platform);
}

/** Adds the Command-line Tools to the SDK the person already has, and touches nothing else of it. */
export async function updateCommandLineTools(options = {}) {
  const sdk = options.sdk ?? await installTargetSdk();
  await installCommandLineTools({ sdk, ...options });
  done(options);
  return { id: 'android-cmdline-tools', home: sdk };
}

/** The sdkmanager to use on this SDK: one it already has (the old `tools/bin` one only runs on an old Java, so a current one is installed beside it), or the Command-line Tools installed now. */
export async function sdkManagerFor(sdk, options = {}) {
  const found = await findSdkManager(sdk, options.platform);
  if (found && !found.legacy) return found.file;
  try { return await installCommandLineTools({ sdk, ...options }); }
  catch (error) { if (found) return found.file; throw error; }
}

/**
 * Installs the Android command-line tools into dataDir, then the platform-tools, one platform and one build-tools
 * through sdkmanager. Licenses are accepted only when the caller passes `acceptLicenses: true` after showing them.
 */
export async function installAndroidSdk({ acceptLicenses, apiLevel = 36, buildTools = '36.0.0', ...options } = {}) {
  requireCondition(acceptLicenses === true, 'ANDROID_LICENSE_NOT_ACCEPTED');
  requireCondition(Number.isInteger(apiLevel) && apiLevel >= 21 && apiLevel <= 99 && /^\d+\.\d+\.\d+(?:-rc\d+)?$/.test(buildTools), 'CONFIG_INVALID');
  const javaHome = options.javaHome ?? await sdkJavaHome();
  const root = options.root ?? toolchainRoot, sdk = options.sdk ?? await installTargetSdk();
  const sdkmanager = await sdkManagerFor(sdk, { root, ...options });
  const run = (args, step, totalBytes, pollMs) => runSdkTool(sdkmanager, [`--sdk_root=${sdk}`, ...args], { sdk, javaHome, signal: options.signal, onProgress: options.onProgress, step, acceptPrompts: true, idle: true, idleMs: options.idleMs, totalBytes, pollMs });
  try { options.onProgress?.({ step: 'licenses' }); } catch {}
  await run(['--licenses'], 'licenses');
  try { options.onProgress?.({ step: 'packages' }); } catch {}
  const packages = ['platform-tools', `platforms;android-${apiLevel}`, `build-tools;${buildTools}`];
  await run(packages, 'packages', await downloadTotal(packages, options, sdk), options.pollMs);
  for (const expected of ['platform-tools', `platforms/android-${apiLevel}`, `build-tools/${buildTools}`]) {
    requireCondition((await lstat(path.join(sdk, expected)).catch(() => null))?.isDirectory(), 'TOOLCHAIN_INSTALL_FAILED');
  }
  done(options);
  return { id: 'android-sdk', home: sdk, apiLevel, buildTools };
}

/** The environment of `emulator -list-avds`: Windows needs its system variables, and the AVD folder is the one the tools use. */
export function emulatorEnv(sdk, platform = process.platform, source = process.env) {
  return { ...windowsChildEnv(platform, source), PATH: source.PATH ?? '', HOME: source.HOME ?? '', ANDROID_SDK_ROOT: sdk, ...(source.ANDROID_AVD_HOME ? { ANDROID_AVD_HOME: source.ANDROID_AVD_HOME } : {}) };
}

const ANDROID_ABIS = { arm64: 'arm64-v8a', x64: 'x86_64' };
/**
 * The emulator needs hardware virtualization: KVM on Linux, the Windows Hypervisor Platform on Windows (macOS has it built in).
 * Checked before the virtual device is created, so a computer that cannot run it hears why instead of getting a device that never starts.
 */
export async function assertEmulatorAcceleration({ platform = process.platform, emulator, env, signal, probe, kvm = () => access('/dev/kvm', constants.R_OK | constants.W_OK) } = {}) {
  if (platform !== 'linux' && platform !== 'win32') return;
  const answer = probe ? await probe() : await checkAcceleration({ emulator, env, signal });
  // Where the emulator could not be asked, Linux still has KVM to look at.
  const missing = answer === 'MISSING' || (answer === 'UNKNOWN' && platform === 'linux' && !await Promise.resolve(kvm()).then(() => true, () => false));
  if (missing) throw new RunnerError('EMULATOR_ACCELERATION_MISSING');
}

export const androidAbi = arch => { requireCondition(Object.hasOwn(ANDROID_ABIS, arch), 'TOOLCHAIN_UNSUPPORTED'); return ANDROID_ABIS[arch]; };

/**
 * Installs the emulator and one Google APIs system image through sdkmanager (the SDK first, when missing), then creates the
 * Runner's own AVD. An AVD that already has that name is left alone.
 */
export async function installAndroidEmulator({ acceptLicenses, apiLevel = 36, ...options } = {}) {
  requireCondition(acceptLicenses === true, 'ANDROID_LICENSE_NOT_ACCEPTED');
  requireCondition(Number.isInteger(apiLevel) && apiLevel >= 21 && apiLevel <= 99, 'CONFIG_INVALID');
  options = { ...options, arch: options.arch ?? await hostAvdArchitecture() };
  const platform = options.platform ?? process.platform, abi = androidAbi(options.arch);
  const sdk = options.sdk ?? await installTargetSdk(), javaHome = options.javaHome ?? await sdkJavaHome();
  const onProgress = event => { if (event.step !== 'done') options.onProgress?.(event); };
  await installAndroidSdk({ acceptLicenses, apiLevel, ...options, sdk, javaHome, onProgress });
  const image = `system-images;android-${apiLevel};google_apis;${abi}`, avd = runnerAvdName(apiLevel);
  const tool = { sdk, javaHome, signal: options.signal, onProgress, pollMs: options.pollMs };
  const sdkmanager = await sdkManagerFor(sdk, { ...options, platform });
  const avdmanager = path.join(path.dirname(sdkmanager), platform === 'win32' ? 'avdmanager.bat' : 'avdmanager');
  const emulator = path.join(sdk, 'emulator', platform === 'win32' ? 'emulator.exe' : 'emulator');
  const avds = () => exec(emulator, ['-list-avds'], { timeout: 60000, signal: options.signal, env: emulatorEnv(sdk, platform) })
    .then(({ stdout }) => stdout.split(/\r?\n/).map(line => line.trim()), error => { throw options.signal?.aborted ? cancelledOr(error, options.signal) : toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Emulador Android'); });
  try { options.onProgress?.({ step: 'emulator' }); } catch {}
  const sized = async packages => ({ totalBytes: await downloadTotal(packages, { ...options, platform, arch: options.arch }, sdk) });
  // The small emulator package comes first: with no acceleration the large system image is never downloaded.
  await runSdkTool(sdkmanager, [`--sdk_root=${sdk}`, 'emulator'], { ...tool, step: 'emulator', acceptPrompts: true, idle: true, idleMs: options.idleMs, ...await sized(['emulator']) });
  await assertEmulatorAcceleration({ platform, emulator, env: emulatorEnv(sdk, platform), signal: options.signal, probe: options.accelerationProbe, kvm: options.kvm });
  try { options.onProgress?.({ step: 'system-image' }); } catch {}
  await runSdkTool(sdkmanager, [`--sdk_root=${sdk}`, image], { ...tool, step: 'system-image', acceptPrompts: true, idle: true, idleMs: options.idleMs, ...await sized([image]) });
  if (!(await avds()).includes(avd)) await runSdkTool(avdmanager, ['create', 'avd', '--name', avd, '--package', image], { ...tool, step: 'avd', answers: 'no\n' });
  requireCondition((await avds()).includes(avd), 'TOOLCHAIN_INSTALL_FAILED');
  done(options);
  return { id: 'android-emulator', avd, apiLevel, abi };
}

const simctlFor = async options => options.xcrun ?? resolveBinary('xcrun', { extraDirs: ['/usr/bin'] });

/** Downloads the iOS platform with the Mac's own Xcode (Xcode itself is never installed by the Runner). */
export async function installIosSimulatorRuntime(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const env = xcodeEnv(options.env ?? process.env, 'en_US.UTF-8');
  const xcrun = await simctlFor(options);
  const hasRuntime = () => exec(xcrun, ['simctl', 'list', 'runtimes'], { timeout: 60000, signal: options.signal, env }).then(({ stdout }) => hasIosRuntime(stdout), () => false);
  if (await hasRuntime()) { done(options); return { id: 'ios-simulator-runtime' }; }
  const xcodebuild = options.xcodebuild ?? await resolveBinary('xcodebuild', { extraDirs: ['/usr/bin'] }).catch(() => null);
  const version = xcodebuild ? await exec(xcodebuild, ['-version'], { timeout: 60000, signal: options.signal, env }).then(({ stdout }) => /^Xcode\s+(\d+)/m.exec(stdout)?.[1] ?? '', () => null) : null;
  if (version === null) {
    // Said as the doctor says it: no Xcode, one that is not selected, or terms not accepted yet.
    const probe = await (options.probeXcode ?? probeXcode)();
    throw new RunnerError(probe.ok ? 'TOOLCHAIN_MISSING' : XCODE_PROBLEMS[probe.reason]);
  }
  // `xcodebuild -downloadPlatform` came with Xcode 15.
  requireCondition(!version || Number(version) >= 15, 'XCODE_TOO_OLD');
  try { options.onProgress?.({ step: 'download' }); } catch {}
  // Apple's download shows neither output nor a folder that grows: no idle limit applies to it.
  await runInstaller(xcodebuild, ['-downloadPlatform', 'iOS'], { env, signal: options.signal, onProgress: options.onProgress, step: 'download', idleMs: options.idleMs });
  requireCondition(await hasRuntime(), 'TOOLCHAIN_INSTALL_FAILED');
  done(options);
  return { id: 'ios-simulator-runtime' };
}

/** On the Mac, opens Apple's own installer for the command-line tools (which carry Git); it finishes outside the Runner. */
export async function installGit(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const xcodeSelect = options.xcodeSelect ?? await resolveBinary('xcode-select', { extraDirs: ['/usr/bin'] });
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' };
  // `git` on a Mac without the tools is a stub that opens the installer by itself, so the tools are checked first.
  const ready = await exec(xcodeSelect, ['-p'], { timeout: 30000, signal: options.signal, env })
    .then(async () => exec(options.git ?? await resolveBinary('git', { extraDirs: ['/usr/bin'] }), ['--version'], { timeout: 30000, signal: options.signal, env })).then(() => true, () => false);
  if (ready) { done(options); return { id: 'git' }; }
  try { options.onProgress?.({ step: 'system-installer' }); } catch {}
  await exec(xcodeSelect, ['--install'], { timeout: 30000, signal: options.signal, env }).catch(error => {
    if (options.signal?.aborted) throw cancelledOr(error, options.signal);
    if (!/already (?:requested|installed)|install requested/i.test(`${error.stderr ?? ''}${error.stdout ?? ''}`)) throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Ferramentas de linha de comando');
  });
  return { id: 'git', pending: true };
}

/** xcbeautify (MIT, github.com/cpisciotta/xcbeautify) 3.2.1, checked 2026-12-15: the universal macOS zip's sha256 matches the one GitHub publishes for the release. */
const XCBEAUTIFY_VERSION = '3.2.1';
const XCBEAUTIFY_SHA256 = '87fdbe786f71d7b2ee28c5c1ca97087587292f2c5c6f9e721cf02db8b2a3c241';
const XCBEAUTIFY_URL = `https://github.com/cpisciotta/xcbeautify/releases/download/${XCBEAUTIFY_VERSION}/xcbeautify-${XCBEAUTIFY_VERSION}-universal-apple-macosx.zip`;

/** The formatter for the iPhone build log: the pinned release, in the Runner's toolchains, no Homebrew. Resolves to its path, or null when it is not available (not a Mac, no network): the log is then shown as xcodebuild prints it. */
export async function installXcbeautify({ dir = managedXcbeautifyDir, root = toolchainRoot, ...options } = {}) {
  if ((options.platform ?? process.platform) !== 'darwin') return null;
  const binary = path.join(dir, `${XCBEAUTIFY_VERSION}/xcbeautify`);
  if (await access(binary, constants.X_OK).then(() => true, () => false)) return binary;
  try {
    await installArchive({ url: options.url ?? XCBEAUTIFY_URL, expectedHex: options.sha256 ?? XCBEAUTIFY_SHA256, root, entry: 'release/xcbeautify', lock: 'xcbeautify', options: { retryDelayMs: 200, ...options },
      async place(extracted) {
        await ownedRoot(dir, root);
        await mkdir(path.dirname(binary), { recursive: true, mode: 0o700 });
        const staged = `${binary}.new-${randomUUID()}`;
        await cp(extracted, staged);
        await chmod(staged, 0o755);
        await rename(staged, binary);
      } });
    return binary;
  } catch { return null; }
}

const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;
const COCOAPODS_VERSION = '1.16.2';
const MAC_RUBY_DIRS = ['/usr/bin'];

/**
 * Installs CocoaPods with the Mac's own Ruby and Bundler into dataDir (no sudo, no shell profile); `pod` is a wrapper that
 * carries its bundle. The system Ruby (2.6) cannot take the newest ffi and nap, and ActiveSupport 6.1 breaks on concurrent-ruby 1.3.5: hence the upper bounds.
 */
export async function installCocoaPods({ version = COCOAPODS_VERSION, ...options } = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  requireCondition(/^\d+\.\d+\.\d+$/.test(version), 'CONFIG_INVALID');
  const home = options.home ?? managedCocoaPodsDir, root = options.root ?? toolchainRoot, pod = path.join(home, 'bin/pod'), libexec = path.join(home, 'libexec');
  const works = () => exec(pod, ['--version'], { timeout: 60000, signal: options.signal, env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' } }).then(() => true, () => false);
  if (await works()) { done(options); return { id: 'cocoapods', home }; }
  const [ruby, bundle] = await Promise.all(['ruby', 'bundle'].map(name => options[name] ?? resolveBinary(name, { extraDirs: MAC_RUBY_DIRS, env: { PATH: '' } })));
  await ownedRoot(root);
  await rm(home, { recursive: true, force: true });
  await mkdir(path.join(home, 'bin'), { recursive: true, mode: 0o700 });
  const { corporateCaFile } = await requestContext(options);
  const bundleEnv = { BUNDLE_GEMFILE: path.join(home, 'Gemfile'), BUNDLE_PATH: path.join(home, 'vendor'), LANG: 'en_US.UTF-8' };
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ...bundleEnv, ...(corporateCaFile ? { SSL_CERT_FILE: corporateCaFile } : {}) };
  for (const name of ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy']) if (process.env[name]) env[name] = process.env[name];
  try { options.onProgress?.({ step: 'install' }); } catch {}
  try {
    await writeFile(path.join(home, 'Gemfile'), `source 'https://rubygems.org'\ngem 'cocoapods', '${version}'\ngem 'ffi', '< 1.17'\ngem 'nap', '< 1.2'\ngem 'concurrent-ruby', '< 1.3.5'\n`, { mode: 0o600 });
    // No total limit: bundler writes a line for every gem it fetches or builds; only silence for `idleMs` means it is stuck.
    await runIdle(bundle, ['install', '--jobs', '4', '--no-cache', '--binstubs', libexec], { cwd: home, env, signal: options.signal, idleMs: options.idleMs ?? BUNDLE_IDLE_MS });
    await writeFile(pod, `#!/bin/sh\nexport BUNDLE_GEMFILE=${shellQuote(bundleEnv.BUNDLE_GEMFILE)} BUNDLE_PATH=${shellQuote(bundleEnv.BUNDLE_PATH)} LANG="\${LANG:-en_US.UTF-8}"\nexec ${shellQuote(ruby)} ${shellQuote(path.join(libexec, 'pod'))} "$@"\n`, { mode: 0o755 });
    await chmod(pod, 0o755);
    try { options.onProgress?.({ step: 'verify' }); } catch {}
    requireCondition(await works(), 'TOOLCHAIN_INSTALL_FAILED');
  } catch (error) {
    await rm(home, { recursive: true, force: true });
    if (options.signal?.aborted) throw cancelledOr(error, options.signal);
    if (error?.idle || error?.ceiling) throw new RunnerError('TOOLCHAIN_DOWNLOAD_INTERRUPTED');
    throw toolFailure(/SSL|certificate|Could not (?:fetch|reach|resolve)|Errno::|getaddrinfo|timed out|Net::/i.test(`${error.stderr ?? ''}`) ? 'TOOLCHAIN_DOWNLOAD_BLOCKED' : 'TOOLCHAIN_INSTALL_FAILED', error, 'CocoaPods');
  }
  done(options);
  return { id: 'cocoapods', home };
}

/** npm `appium-webdriveragent`, checked 2026-12-02: the registry's `dist.integrity` (sha512) matches the tarball downloaded from registry.npmjs.org. */
export const WDA_VERSION = '17.2.1';
const WDA_SHA512 = 'dbe4771a90c8567cc1174e899c8607e2dc3384ad9b3504800eecdc71f633b277ee548b28fedbbe8c1b4c0e7344dedd699273538c6a4afe69df813068e6f76880';
const WDA_TARBALL = `https://registry.npmjs.org/appium-webdriveragent/-/appium-webdriveragent-${WDA_VERSION}.tgz`;

/** Where the pinned WebDriverAgent project lives once installed. */
export const wdaSourceDir = (root = managedWdaDir) => path.join(root, WDA_VERSION, 'source');

/** Downloads the pinned WebDriverAgent project (the npm package, verified by SHA-512) into dataDir; no-op when it is already there. */
export async function installWebDriverAgent(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const root = options.root ?? managedWdaDir, source = wdaSourceDir(root);
  if (existsSync(path.join(source, 'WebDriverAgent.xcodeproj'))) { done(options); return { id: 'webdriveragent', version: WDA_VERSION, source }; }
  await installArchive({ url: options.url ?? WDA_TARBALL, expectedHex: options.sha512 ?? WDA_SHA512, algorithm: 'sha512', root, entry: 'package', lock: 'webdriveragent', options,
    async place(extracted) {
      requireCondition(existsSync(path.join(extracted, 'WebDriverAgent.xcodeproj')), 'TOOLCHAIN_INSTALL_FAILED');
      // Beside the source live the builds per Xcode: only the source is replaced, and an existing one stays until the new one is in place.
      await mkdir(path.dirname(source), { recursive: true, mode: 0o700 });
      await swapInFolder(extracted, source);
    } });
  done(options);
  return { id: 'webdriveragent', version: WDA_VERSION, source };
}
