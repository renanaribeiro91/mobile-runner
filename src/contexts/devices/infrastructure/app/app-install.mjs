import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { toolFailure } from '../../../../shared/process/failures/tool-failure.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { adbInstall, installInProfile, removeDebugInstall } from '../android/app/android-install.mjs';
import { androidProfile } from '../android/app/android-app.mjs';
import { checkedApp, run } from '../connection/command/device-command.mjs';
import { androidInstallFailure, androidProfileInstallRefused } from '../connection/failures/device-failures.mjs';
import { retryWhileLocked } from '../connection/lock/device-lock.mjs';
import { coreDeviceId, isPhysicalIos } from '../ios/device/devicectl/physical-iphone.mjs';
import { devicectl, xcrun } from '../ios/device/devicectl/devicectl.mjs';
import { installOnIphone, removeIphoneApp } from '../ios/device/app/iphone-app.mjs';
import { shareTrust } from '../ios/simulator/trust/simulator-trust.mjs';
import { SIMULATOR_TRUST_SHARED } from '../ios/simulator/trust/simulator-trust.constants.mjs';
import { onDevice } from '../android/adb/adb-address.mjs';

/** Puts the app on the device, clean (see `removeDebugInstall`). The package is there when this returns; opening it is `launchApp`'s own step. `onProgress(message)` reports the transfer; `confirm({ appId, device, source })` asks the person before anything from a store is removed. */
export async function installApp(platform, device, artifact, appId, { signal, androidUser, onLocked, onProgress, confirm } = {}) {
  checkedApp(device, appId);
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const profile = await androidProfile(device, androidUser, adb);
    const user = profile ? ['--user', String(profile.id)] : [];
    // A stopped work profile has no storage unlocked yet; -w returns once it is usable.
    if (profile && !profile.running) await run(adb, [...onDevice(device), 'shell', 'am', 'start-user', '-w', String(profile.id)], 60000).catch(() => { throw new RunnerError('ANDROID_PROFILE_NOT_RUNNING', { profile: profile.kind }); });
    const { reinstalled, kept } = await removeDebugInstall(adb, device, appId, profile, { confirm });
    onProgress?.(`Enviando o app ao aparelho…`);
    await adbInstall(adb, device, [...user, ...(reinstalled ? [] : ['-r']), '-t', '-d', artifact], { signal }).catch(async error => {
      if (error instanceof RunnerError) throw error;
      if (profile && androidProfileInstallRefused(error)) return installInProfile(adb, device, profile, appId, artifact, { signal });
      throw androidInstallFailure(error, profile);
    });
    return { reinstalled, ...(kept ? { kept } : {}) };
  }
  if (isPhysicalIos(device)) {
    const { reinstalled, kept } = await removeIphoneApp(device, appId, { confirm });
    await retryWhileLocked(() => installOnIphone(device, artifact, { signal, onProgress }), 'APP_INSTALL_FAILED', { signal, onLocked });
    return { reinstalled, ...(kept ? { kept } : {}) };
  }
  const tool = await xcrun();
  // The Simulator can have shut down while the app was building (a long build outlives it): it is switched on again before installing, which costs nothing when it is up.
  await run(tool, ['simctl', 'boot', device], 60000).catch(() => {});
  await run(tool, ['simctl', 'bootstatus', device, '-b'], 240000).catch(() => {});
  if (await shareTrust(tool, device).catch(() => 0)) onProgress?.(SIMULATOR_TRUST_SHARED);
  const present = await run(tool, ['simctl', 'get_app_container', device, appId], 15000).then(() => true, () => false);
  const reinstalled = present && await run(tool, ['simctl', 'uninstall', device, appId], 60000).then(() => true, () => false);
  await run(tool, ['simctl', 'install', device, artifact], 300000).catch(error => { throw toolFailure('APP_INSTALL_FAILED', error, 'Instalar o app'); });
  return { reinstalled };
}

/** Whether the app is on the device now, as the device itself says; any doubt (a tool that failed, a device that does not answer) is `false`. */
export async function appInstalled(platform, device, appId, { androidUser, ctl = devicectl } = {}) {
  try {
    checkedApp(device, appId);
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const profile = await androidProfile(device, androidUser, adb);
      return /^package:/m.test(await run(adb, [...onDevice(device), 'shell', 'pm', 'path', ...(profile ? ['--user', String(profile.id)] : []), appId], 15000));
    }
    if (isPhysicalIos(device)) return Boolean((await ctl(['device', 'info', 'apps', '--device', coreDeviceId(device), '--bundle-id', appId])).apps?.[0]);
    return await run(await xcrun(), ['simctl', 'get_app_container', device, appId], 15000).then(() => true, () => false);
  } catch { return false; }
}

/** Takes the app the Runner installed for a session off the device; a device that does not answer leaves it, and the caller says so. Returns whether the command ran. */
export async function uninstallApp(platform, device, appId, { androidUser, ctl = devicectl } = {}) {
  try {
    checkedApp(device, appId);
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const profile = await androidProfile(device, androidUser, adb);
      await (profile ? run(adb, [...onDevice(device), 'shell', 'pm', 'uninstall', '--user', String(profile.id), appId], 60000) : run(adb, [...onDevice(device), 'uninstall', appId], 60000));
    } else if (isPhysicalIos(device)) await ctl(['device', 'uninstall', 'app', '--device', coreDeviceId(device), appId]);
    else await run(await xcrun(), ['simctl', 'uninstall', device, appId], 60000);
    return true;
  } catch { return false; }
}
