import { exec } from '../../../../../../shared/process/execution/child/child.mjs';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { windowsChildEnv } from '../../../../../../shared/process/execution/binary/windows-env.mjs';
import { hostAvdArchitecture } from '../../../android/android-sdk.mjs';
import { forgetJdkChoices } from '../../../java/jdk.mjs';
import { forgetToolProbes } from '../../../environment/tools/tool-probes.mjs';
import { javaBinary, managedJdkDir, managedJdkHome, toolchainRoot } from '../../../environment/tools/toolchains.mjs';
import { JDK_MAJORS } from '../../../environment/tools/toolchains.constants.mjs';
import { done, installArchive } from '../archive/install-archive.mjs';
import { fetchText, requestContext } from '../archive/download.mjs';
import { swapInFolder } from '../archive/owned-folder.mjs';
import { ADOPTIUM_API, FAILED_FOR_MS } from './install-jdk.constants.mjs';
import { DIGEST } from '../../../../../../shared/domain/values/state/digests.constants.mjs';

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
  requireCondition(official && DIGEST.test(checksum) && /\.(?:tar\.gz|zip)$/.test(name) && /^jdk-[\w.+-]+$/.test(release), 'TOOLCHAIN_INSTALL_FAILED');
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

const failures = new Map();
/** Installs the JDK a build is missing and answers its home; null when it did not work, and a network that blocks it is not asked again for a minute. */
export async function installMissingJdk(major, { install = installJdk, now = Date.now, signal } = {}) {
  if (now() - (failures.get(major) ?? -Infinity) < FAILED_FOR_MS) return null;
  try { return (await install(major, { signal })).home; }
  catch (error) { if (signal?.aborted) throw error; failures.set(major, now()); return null; }
}
