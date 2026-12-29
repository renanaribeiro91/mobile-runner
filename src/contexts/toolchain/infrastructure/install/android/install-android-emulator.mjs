import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { windowsChildEnv } from '../../../../../shared/process/execution/binary/windows-env.mjs';
import { checkAcceleration } from '../../android/acceleration.mjs';
import { hostAvdArchitecture, runnerAvdName } from '../../android/android-sdk.mjs';
import { androidHomes, runSdkTool } from './sdk-tool.mjs';
import { downloadTotal, sdkManagerFor } from './command-line-tools.mjs';
import { installAndroidSdk, installTargetSdk, sdkJavaHome } from './install-android-sdk.mjs';
import { settleSdkPackage } from './sdk-package.mjs';
import { cancelledOr } from '../common/archive/download.mjs';
import { done } from '../common/archive/install-archive.mjs';
import { ANDROID_ABIS } from './install-android-emulator.constants.mjs';

/** The environment of `emulator -list-avds`: Windows needs its system variables, and the AVD folder is the one the tools use. */
export function emulatorEnv(sdk, platform = process.platform, source = process.env) {
  return { ...windowsChildEnv(platform, source), PATH: source.PATH ?? '', HOME: source.HOME ?? '', ANDROID_SDK_ROOT: sdk, ...androidHomes(source) };
}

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
  await settleSdkPackage(sdk, 'emulator');
  await assertEmulatorAcceleration({ platform, emulator, env: emulatorEnv(sdk, platform), signal: options.signal, probe: options.accelerationProbe, kvm: options.kvm });
  try { options.onProgress?.({ step: 'system-image' }); } catch {}
  await runSdkTool(sdkmanager, [`--sdk_root=${sdk}`, image], { ...tool, step: 'system-image', acceptPrompts: true, idle: true, idleMs: options.idleMs, ...await sized([image]) });
  if (!(await avds()).includes(avd)) await runSdkTool(avdmanager, ['create', 'avd', '--name', avd, '--package', image], { ...tool, step: 'avd', answers: 'no\n' });
  requireCondition((await avds()).includes(avd), 'TOOLCHAIN_INSTALL_FAILED');
  done(options);
  return { id: 'android-emulator', avd, apiLevel, abi };
}
