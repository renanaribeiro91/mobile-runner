import { setTimeout as delay } from 'node:timers/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { deviceId, run } from '../../connection/device-command.mjs';
import { isPhysicalIos, xcrun } from '../device/devicectl.mjs';

/** Whether this Simulator is booted; `undefined` when `simctl` could not be asked. */
export async function simulatorBooted(device, { read = run } = {}) {
  const listing = await read(await xcrun(), ['simctl', 'list', 'devices', '--json', device], 10000).catch(() => null);
  if (listing === null) return undefined;
  try { return Object.values(JSON.parse(listing).devices).flat().some(item => item.udid === device && item.state === 'Booted'); } catch { return undefined; }
}

/** `launchctl list` keeps a crashed app listed with "-" as its pid: only a numeric pid means it is running. */
export function simulatorAppRunning(listing, appId) {
  return listing.split(/\r?\n/).some(line => /^\d+\s/.test(line) && line.includes(appId));
}

/** Opens the Simulator app on a device that is already running, without restarting anything. */
export async function openSimulatorWindow(udid, { exec = run, platform = process.platform } = {}) {
  requireCondition(platform === 'darwin', 'DEVICE_OPEN_UNSUPPORTED');
  requireCondition(/^[A-F0-9-]{36}$/i.test(udid), 'DEVICE_ACTION_UNAVAILABLE');
  await exec(await resolveBinary('open', { extraDirs: ['/usr/bin'] }), ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid], 15000).catch(error => { throw toolFailure('DEVICE_OPEN_FAILED', error, 'Simulador'); });
}

const simulatorRunning = async exec => exec(await resolveBinary('pgrep', { extraDirs: ['/usr/bin'] }), ['-x', 'Simulator'], 5000).then(() => true, () => false);

// Both scripts use the system frameworks (the window list, the running-app quit request), never an Apple Event to another app: the packaged app needs no Automation permission from the person.
const SIMULATOR_WINDOWS = "ObjC.import('CoreGraphics'); ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID))).filter(window => window.kCGWindowOwnerName === 'Simulator' && window.kCGWindowLayer === 0 && window.kCGWindowBounds.Width >= 100 && window.kCGWindowBounds.Height >= 100).length";

const QUIT_SIMULATOR = "ObjC.import('AppKit'); const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.apple.iphonesimulator'); let asked = 0; for (let i = 0; i < apps.count; i++) if (apps.objectAtIndex(i).terminate) asked++; asked";

/**
 * Whether the Simulator app has a window open on this Mac. The app running with every window closed (the red button) is not "outside": the devices keep running and the picture stays in the Runner.
 * The window list names no device without the person's Screen Recording permission, so this says whether any Simulator window is open, not whose it is.
 */
export async function simulatorWindowOpen({ exec = run, platform = process.platform } = {}) {
  if (platform !== 'darwin' || !(await simulatorRunning(exec))) return false;
  return Number.parseInt(await exec(await resolveBinary('osascript', { extraDirs: ['/usr/bin'] }), ['-l', 'JavaScript', '-e', SIMULATOR_WINDOWS], 10000).catch(() => '1'), 10) > 0;
}

/**
 * Quits the Simulator app and leaves the devices booted: every Simulator window closes, the other simulators included, and they keep running. Quitting shuts the devices down unless the app's own
 * `DetachOnAppQuit` setting is on, so it is on only while the app quits and goes back to what it was (absent or not) after: the person's other Simulator settings are never changed.
 */
export async function closeSimulatorWindow({ exec = run, platform = process.platform, waitMs = 15000, pollMs = 250 } = {}) {
  requireCondition(platform === 'darwin', 'DEVICE_OPEN_UNSUPPORTED');
  if (!(await simulatorRunning(exec))) return;
  const defaults = await resolveBinary('defaults', { extraDirs: ['/usr/bin'] });
  const domain = 'com.apple.iphonesimulator', key = 'DetachOnAppQuit';
  const before = (await exec(defaults, ['read', domain, key], 5000).catch(() => '')).trim();
  try {
    await exec(defaults, ['write', domain, key, '-bool', 'true'], 5000);
    await exec(await resolveBinary('osascript', { extraDirs: ['/usr/bin'] }), ['-l', 'JavaScript', '-e', QUIT_SIMULATOR], 15000).catch(error => { throw toolFailure('DEVICE_CLOSE_FAILED', error, 'Simulador'); });
    const end = Date.now() + waitMs;
    while (await simulatorRunning(exec)) {
      requireCondition(Date.now() < end, 'DEVICE_CLOSE_FAILED');
      await delay(pollMs);
    }
  } finally {
    await exec(defaults, before ? ['write', domain, key, '-bool', before === '1' ? 'true' : 'false'] : ['delete', domain, key], 5000).catch(() => {});
  }
}

/** Runs `xcrun simctl <verb> <this Simulator> ...args` (the device always goes right after the verb); the output comes back as text. */
export const simctlRunner = (device, { exec = run } = {}) => {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'DEVICE_ACTION_UNAVAILABLE');
  return async (verb, args, timeout = 30000) => exec(await xcrun(), ['simctl', verb, device, ...args], timeout);
};
