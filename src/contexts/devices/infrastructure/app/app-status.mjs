import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { appPid } from '../android/app/android-app.mjs';
import { run } from '../connection/command/device-command.mjs';
import { isPhysicalIos, physicalAppProcess } from '../ios/device/devicectl/physical-iphone.mjs';
import { devicectl, xcrun } from '../ios/device/devicectl/devicectl.mjs';
import { physicalAppStatus } from '../ios/device/app/iphone-app.mjs';
import { simulatorAppPid, simulatorBooted } from '../ios/simulator/window/simulator.mjs';
import { adbPhones, reconnectWireless } from '../android/adb/adb-address.mjs';

/** The process of the app in a Simulator; nothing when it is closed or the Simulator could not be asked. */
export async function simulatorAppProcess(device, appId) {
  return simulatorAppPid(await run(await xcrun(), ['simctl', 'spawn', device, 'launchctl', 'list'], 10000).catch(() => ''), appId);
}

/** Whether the app runs: `true` or `false` when detected, `undefined` when the device could not be asked (an iPhone whose devicectl failed), which never counts as "closed". */
export async function stillRunning(platform, device, appId, ctl = devicectl) {
  if (platform === 'android') return /^\d+/.test(await appPid(await androidTool('adb'), device, appId));
  if (isPhysicalIos(device)) return physicalAppProcess(device, appId, ctl).then(Boolean, () => undefined);
  return await simulatorAppProcess(device, appId) !== undefined;
}

/**
 * What the device says about the app right now, with the same rule on every platform: 'DEVICE_LOST' when the device is not reachable (adb does not list it as ready,
 * the Simulator is not booted, the iPhone is not listed or devicectl calls it unavailable), else 'OPEN' or 'CLOSED' from `stillRunning`.
 * `undefined` when the device or its tools could not be asked, which is never a change.
 * @param {'android' | 'ios'} platform
 */
export async function appStatus(platform, device, appId, { ctl = devicectl, read = run, running = stillRunning } = {}) {
  let reachable;
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const phones = await adbPhones(adb, read).catch(() => null);
    if (phones === null) return undefined;
    reachable = phones.some(item => item.id === device && item.state === 'device') || await reconnectWireless(adb, device, read);
  } else if (isPhysicalIos(device)) {
    return physicalAppStatus(device, appId, ctl);
  } else {
    reachable = await simulatorBooted(device, { read });
    if (reachable === undefined) return undefined;
  }
  if (!reachable) return 'DEVICE_LOST';
  const open = await running(platform, device, appId, ctl);
  return open === undefined ? undefined : open ? 'OPEN' : 'CLOSED';
}
