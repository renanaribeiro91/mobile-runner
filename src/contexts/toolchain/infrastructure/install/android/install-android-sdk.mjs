import { constants } from 'node:fs';
import { access, lstat } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidSdkPath } from '../../android/android-sdk.mjs';
import { resolveJava } from '../../java/java-runtime.mjs';
import { managedAndroidSdk, toolchainRoot } from '../../environment/tools/toolchains.mjs';
import { done } from '../common/archive/install-archive.mjs';
import { downloadTotal, installCommandLineTools, sdkManagerFor } from './command-line-tools.mjs';
import { runSdkTool } from './sdk-tool.mjs';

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

/** Adds the Command-line Tools to the SDK the person already has, and touches nothing else of it. */
export async function updateCommandLineTools(options = {}) {
  const sdk = options.sdk ?? await installTargetSdk();
  await installCommandLineTools({ sdk, ...options });
  done(options);
  return { id: 'android-cmdline-tools', home: sdk };
}

/** Brings the device tool and, when it is here, the emulator to their newest version, with the platforms and virtual devices left as they are. */
export async function updateAndroidSdk({ acceptLicenses, ...options } = {}) {
  requireCondition(acceptLicenses === true, 'ANDROID_LICENSE_NOT_ACCEPTED');
  const sdk = options.sdk ?? await installTargetSdk(), javaHome = options.javaHome ?? await sdkJavaHome();
  const packages = ['platform-tools', ...await access(path.join(sdk, 'emulator')).then(() => ['emulator'], () => [])];
  const sdkmanager = await sdkManagerFor(sdk, options);
  try { options.onProgress?.({ step: 'packages' }); } catch {}
  await runSdkTool(sdkmanager, [`--sdk_root=${sdk}`, ...packages], { sdk, javaHome, signal: options.signal, onProgress: options.onProgress, step: 'packages', acceptPrompts: true, idle: true, idleMs: options.idleMs });
  done(options);
  return { id: 'android-sdk-update', home: sdk };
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
