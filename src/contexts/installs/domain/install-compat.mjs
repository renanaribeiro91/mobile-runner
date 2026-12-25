// @ts-check
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';

const KIND_PLATFORM = { apk: 'android', ipa: 'ios', app: 'ios' };

/** The platform an installable file is for, or null when the Runner cannot install it (an .aab is a store bundle, not an app). */
export const platformOfFile = extension => KIND_PLATFORM[String(extension).replace(/^\./, '').toLowerCase()] ?? null;

const versionParts = value => String(value ?? '').split('.').map(part => Number.parseInt(part, 10) || 0);
const olderThan = (have, need) => {
  const [a, b] = [versionParts(have), versionParts(need)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
};

/**
 * What can be known about installing `app` on `device` before trying, from the file and the device alone. A fact that cannot be read is skipped, never guessed:
 * the install is then tried and the system's own refusal is shown. Returns the first problem as a catalog code, or null.
 * @param {{ kind: 'apk'|'ipa'|'app', abis?: string[], minSdk?: number|null, minOs?: string|null, simulatorBuild?: boolean|null, provisionedDevices?: string[]|null }} app
 * @param {{ platform: 'android'|'ios', physical?: boolean, abis?: string[], sdk?: number|null, osVersion?: string|null, udid?: string|null }} device
 */
export function installProblem(app, device) {
  if (KIND_PLATFORM[app.kind] !== device.platform) return 'INSTALL_PLATFORM_MISMATCH';
  if (device.platform === 'android') {
    if (app.abis?.length && device.abis?.length && !app.abis.some(abi => device.abis?.includes(abi))) return 'INSTALL_ARCH_INCOMPATIBLE';
    if (app.minSdk != null && device.sdk != null && device.sdk < app.minSdk) return 'INSTALL_OS_TOO_OLD';
    return null;
  }
  if (app.kind === 'ipa' && !device.physical) return 'INSTALL_IPA_ON_SIMULATOR';
  if (app.simulatorBuild === true && device.physical) return 'INSTALL_SIMULATOR_BUILD_ON_DEVICE';
  if (app.simulatorBuild === false && !device.physical) return 'INSTALL_DEVICE_BUILD_ON_SIMULATOR';
  if (app.minOs && device.osVersion && olderThan(device.osVersion, app.minOs)) return 'INSTALL_OS_TOO_OLD';
  if (device.physical && app.provisionedDevices?.length && device.udid && !app.provisionedDevices.includes(device.udid)) return 'INSTALL_DEVICE_NOT_IN_PROFILE';
  return null;
}

/** @throws {RunnerError} the first thing that already says the install cannot work. */
export function assertInstallable(app, device) {
  const code = installProblem(app, device);
  if (code) throw new RunnerError(code);
}
