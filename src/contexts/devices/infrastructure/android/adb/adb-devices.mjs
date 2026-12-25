import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { deviceId, run } from '../../connection/device-command.mjs';
import { adbPhones, onDevice, reconnectWireless, wirelessSerial } from './adb-address.mjs';
import { androidProfiles, parseAndroidUsers } from '../app/android-profiles.mjs';
import { parseAdbDevices } from './android.mjs';

/** Makes the device's own localhost:port reach this machine's port over USB; the returned function removes it. */
export async function reversePort(serial, port) {
  const adb = await androidTool('adb');
  const open = () => run(adb, [...onDevice(serial), 'reverse', `tcp:${port}`, `tcp:${port}`], 10000);
  await open().catch(async () => {
    // The cable may have been pulled: the way is read again before asking for the phone.
    const there = (await adbPhones(adb).catch(() => [])).some(phone => phone.id === serial && phone.attached);
    if (!there) await reconnectWireless(adb, serial);
    await run(adb, [...onDevice(serial), 'wait-for-device'], 30000).catch(() => {});
    await open();
  });
  return () => run(adb, [...onDevice(serial), 'reverse', '--remove', `tcp:${port}`], 10000).catch(() => {});
}

/** The ports of this machine the device reaches now; undefined when it could not be asked. */
export async function reversedPorts(serial, exec = run) {
  const listed = await exec(await androidTool('adb'), [...onDevice(serial), 'reverse', '--list'], 10000).catch(() => undefined);
  return listed === undefined ? undefined : [...listed.matchAll(/\btcp:(\d+)\s+tcp:\d+/g)].map(match => Number(match[1]));
}

// One `pm list users` per connected device is enough for the picker; the entry goes away with the device.
const PROFILE_TTL_MS = 60000;

export const profileCache = new Map();

export async function cachedProfiles(adb, serial) {
  const hit = profileCache.get(serial);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profiles;
  const listing = await run(adb, [...onDevice(serial), 'shell', 'pm', 'list', 'users'], 5000).catch(() => '');
  const profiles = androidProfiles(parseAndroidUsers(listing));
  profileCache.set(serial, { at: Date.now(), profiles });
  return profiles;
}

const ADB_PROBLEM_STATES = { unauthorized: 'UNAUTHORIZED', offline: 'OFFLINE', 'no permissions': 'NO_PERMISSIONS', authorizing: 'CONNECTING', connecting: 'CONNECTING' };

/** What `adb devices -l` shows as picker entries. A phone that adb sees but cannot use is listed with its own state, so the person is told why instead of finding nothing. Only a phone is physical: an emulator that adb reports offline is just not up yet. */
export function androidAdbTargets(devices) {
  return devices.flatMap(device => {
    const physical = !device.id.startsWith('emulator-');
    const connection = wirelessSerial(device.serial ?? device.id) ? 'wifi' : 'usb';
    if (device.attached) return [{ id: device.id, name: physical ? device.model ?? device.id : device.id, state: 'ATTACHED', ...(physical ? { physical, connection } : {}) }];
    return physical && ADB_PROBLEM_STATES[device.state] ? [{ id: device.id, name: device.model ?? device.id, state: ADB_PROBLEM_STATES[device.state], physical, connection }] : [];
  });
}

/** The virtual device a running emulator was started from; empty while it cannot answer yet. */
export async function avdNameOf(adb, serial) {
  return (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.boot.qemu.avd_name'], 5000).catch(() => '')).trim() ||
    (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu.avd_name'], 5000).catch(() => '')).trim(); // older emulators
}

/** Whether adb still lists this emulator: it is not when its process ended (the person closed its window with the X). */
export async function emulatorAttached(serial) {
  requireCondition(deviceId.test(serial), 'DEVICE_ACTION_UNAVAILABLE');
  return parseAdbDevices(await run(await androidTool('adb'), ['devices'])).some(device => device.id === serial && device.attached);
}

/** Runs adb against one device; the output comes back as text. */
export const adbRunner = (device, { exec = run } = {}) => {
  requireCondition(deviceId.test(device), 'DEVICE_ACTION_UNAVAILABLE');
  return async (args, timeout = 10000) => exec(await androidTool('adb'), [...onDevice(device), ...args], timeout);
};
