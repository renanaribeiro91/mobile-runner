import { requireCondition } from '../../../../shared/domain/errors.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android-sdk.mjs';
import { deviceId, run } from '../device-command.mjs';
import { androidProfiles, parseAndroidUsers } from './android-profiles.mjs';
import { parseAdbDevices } from './android.mjs';

/** Makes the device's own localhost:port reach this machine's port over USB; the returned function removes it. */
export async function reversePort(serial, port) {
  const adb = await androidTool('adb');
  const open = () => run(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], 10000);
  await open().catch(async () => {
    await reconnectWireless(adb, serial);
    await run(adb, ['-s', serial, 'wait-for-device'], 30000).catch(() => {});
    await open();
  });
  return () => run(adb, ['-s', serial, 'reverse', '--remove', `tcp:${port}`], 10000).catch(() => {});
}

/** The ports of this machine the device reaches now; undefined when it could not be asked. */
export async function reversedPorts(serial, exec = run) {
  const listed = await exec(await androidTool('adb'), ['-s', serial, 'reverse', '--list'], 10000).catch(() => undefined);
  return listed === undefined ? undefined : [...listed.matchAll(/\btcp:(\d+)\s+tcp:\d+/g)].map(match => Number(match[1]));
}

// One `pm list users` per connected device is enough for the picker; the entry goes away with the device.
const PROFILE_TTL_MS = 60000;

export const profileCache = new Map();

export async function cachedProfiles(adb, serial) {
  const hit = profileCache.get(serial);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profiles;
  const listing = await run(adb, ['-s', serial, 'shell', 'pm', 'list', 'users'], 5000).catch(() => '');
  const profiles = androidProfiles(parseAndroidUsers(listing));
  profileCache.set(serial, { at: Date.now(), profiles });
  return profiles;
}

const ADB_PROBLEM_STATES = { unauthorized: 'UNAUTHORIZED', offline: 'OFFLINE', 'no permissions': 'NO_PERMISSIONS', authorizing: 'CONNECTING', connecting: 'CONNECTING' };

/** What `adb devices -l` shows as picker entries. A phone that adb sees but cannot use is listed with its own state, so the person is told why instead of finding nothing. Only a phone is physical: an emulator that adb reports offline is just not up yet. */
export function androidAdbTargets(devices) {
  return devices.flatMap(device => {
    const physical = !device.id.startsWith('emulator-');
    const connection = wirelessSerial(device.id) ? 'wifi' : 'usb';
    if (device.attached) return [{ id: device.id, name: physical ? device.model ?? device.id : device.id, state: 'ATTACHED', ...(physical ? { physical, connection } : {}) }];
    return physical && ADB_PROBLEM_STATES[device.state] ? [{ id: device.id, name: device.model ?? device.id, state: ADB_PROBLEM_STATES[device.state], physical, connection }] : [];
  });
}

/** The virtual device a running emulator was started from; empty while it cannot answer yet. */
export async function avdNameOf(adb, serial) {
  return (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.boot.qemu.avd_name'], 5000).catch(() => '')).trim() ||
    (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu.avd_name'], 5000).catch(() => '')).trim(); // older emulators
}

const wirelessSerial = serial => /:\d+$|_adb-tls-|^adb-/.test(serial);

/** Asks adb for a phone it reached by address and dropped (the network changed, a VPN came or went): adb looks for the paired ones by itself, never for these. Whether it is back. */
export async function reconnectWireless(adb, serial, exec = run) {
  if (!/^[\w.-]+:\d+$/.test(serial)) return false;
  return /\bconnected to\b/.test(await exec(adb, ['connect', serial], 8000).catch(() => ''));
}

/** The cable's serial for a device the Runner reaches by Wi-Fi, when the same phone is also plugged in; nothing otherwise. */
export async function cableSerialFor(adb, device, exec = run) {
  if (!wirelessSerial(device)) return undefined;
  const id = (await exec(adb, ['-s', device, 'shell', 'getprop', 'ro.serialno'], 10000).catch(() => '')).trim();
  if (!id) return undefined;
  const listed = await exec(adb, ['devices'], 10000).catch(() => '');
  return listed.split(/\r?\n/).map(line => line.split(/\s+/)).find(([serial, state]) => serial === id && state === 'device')?.[0];
}

/** Whether adb still lists this emulator: it is not when its process ended (the person closed its window with the X). */
export async function emulatorAttached(serial) {
  requireCondition(deviceId.test(serial), 'DEVICE_ACTION_UNAVAILABLE');
  return parseAdbDevices(await run(await androidTool('adb'), ['devices'])).some(device => device.id === serial && device.attached);
}

/** Runs adb against one device; the output comes back as text. */
export const adbRunner = (device, { exec = run } = {}) => {
  requireCondition(deviceId.test(device), 'DEVICE_ACTION_UNAVAILABLE');
  return async (args, timeout = 10000) => exec(await androidTool('adb'), ['-s', device, ...args], timeout);
};
