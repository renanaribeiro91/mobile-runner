import { constants, existsSync } from 'node:fs';
import { access, lstat } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { javaProxyOptions } from '../../../../../shared/network/system-proxy.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { androidSdkPath, hostAvdArchitecture } from '../../android/android-sdk.mjs';
import { resolveJava } from '../../java/java-runtime.mjs';
import { javaTrustOptions } from '../../java/java-truststore.mjs';
import { findSdkManager } from '../../android/sdkmanager.mjs';
import { managedAndroidSdk, toolchainRoot } from '../../environment/tools/toolchains.mjs';
import { done, fetchText, installArchive, ownedRoot, requestContext, swapInFolder } from '../common/archive/install-archive.mjs';
import { runInstaller } from '../common/installer/watched-installer.mjs';
import { ANDROID_REPOSITORY, ANDROID_MANIFEST, ANDROID_HOMES } from './install-android-sdk.constants.mjs';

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
export async function downloadTotal(packages, options, sdk) {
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

/** Where the person keeps the Android settings and virtual devices, when it is not the default folder: every Android tool has to look in the same place. @param {NodeJS.ProcessEnv} source */
export const androidHomes = source => Object.fromEntries(ANDROID_HOMES.filter(name => source[name]).map(name => [name, source[name]]));

/** The minimal environment of an Android command-line tool. */
export function sdkToolEnv({ sdk, javaHome, platform = process.platform, source = process.env, trust = '' }) {
  return { ...windowsChildEnv(platform, source), PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${source.PATH ?? ''}`, JAVA_HOME: javaHome, ANDROID_SDK_ROOT: sdk, ...androidHomes(source), HOME: source.HOME ?? '', LANG: 'en_US.UTF-8',
    JAVA_TOOL_OPTIONS: [source.JAVA_TOOL_OPTIONS, javaProxyOptions(source), trust].filter(Boolean).join(' ') };
}

/** Runs an Android command-line tool with the user's explicit license acceptance. */
export async function runSdkTool(binary, args, { sdk, javaHome, ...rest }) {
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
  const java = await resolveJava({ minMajor: 17, prefer: 21 });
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
