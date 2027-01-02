// @ts-check
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { parseAdbDevices } from './android.mjs';
import { connectPhone } from '../wireless/adb-wireless.mjs';
import { behindBridge } from '../wireless/wifi-way.mjs';
import { SHARED_SERIAL } from './adb-address.constants.mjs';

/**
 * Where each Android phone answers now. adb names the same phone by its serial on the cable and by an address on Wi-Fi; for the Runner it is one phone, known by its serial,
 * and every adb command asks here for the way to it. Pulling the cable changes the way, never the phone.
 */
/** @type {Map<string, string>} The phone, and the name adb answers to now. */
const ways = new Map();
/** @type {Map<string, string>} The phone, and the last Wi-Fi address it had. */
const lastWifi = new Map();
/** @type {Map<string, string>} A Wi-Fi address adb lists, and the phone there. */
const phoneAt = new Map();

export const wirelessSerial = (/** @type {string} */ serial) => /:\d+$|_adb-tls-|^adb-/.test(serial);

/** The arguments that point adb at this device, by the way it can be reached now. @param {string} id */
export const onDevice = id => ['-s', ways.get(id) ?? id];

/** Where a phone that adb reaches by address answers on the Wi-Fi; none on the cable or when adb found it by name. @param {string} id @returns {import('../../connection/presence/wifi-presence.mjs').Place | undefined} */
export function wifiPlace(id) {
  const found = /^\[?([\d.a-f:]+)\]?:(\d+)$/i.exec(behindBridge(ways.get(id) ?? id));
  return found ? { host: found[1], port: Number(found[2]) } : undefined;
}

/** @param {string} adb @param {string} serial @param {typeof run} exec */
async function phoneOf(adb, serial, exec) {
  const own = (await exec(adb, ['-s', serial, 'shell', 'getprop', 'ro.serialno'], 5000).catch(() => '')).trim();
  return deviceId.test(own) && !SHARED_SERIAL.test(own) ? own : undefined;
}

/** `adb devices`, each phone once: on the cable and on Wi-Fi at the same time it is one, reached by the cable. @param {string} adb @param {typeof run} [exec] */
export async function adbPhones(adb, exec = run) {
  const listed = parseAdbDevices(await exec(adb, ['devices', '-l'], 10000));
  for (const serial of phoneAt.keys()) if (!listed.some(device => device.id === serial)) phoneAt.delete(serial);
  const found = await Promise.all(listed.map(async device => {
    const wifi = wirelessSerial(device.id);
    if (wifi && device.attached && !phoneAt.has(device.id)) {
      const phone = await phoneOf(adb, device.id, exec);
      if (phone) phoneAt.set(device.id, phone);
    }
    return { ...device, id: phoneAt.get(device.id) ?? device.id, serial: device.id, wifi };
  }));
  const rank = (/** @type {typeof found[number]} */ device) => (device.attached ? 0 : 2) + (device.wifi ? 1 : 0);
  for (const device of found) if (device.wifi && device.attached) lastWifi.set(device.id, device.serial);
  const each = found.filter(device => found.every(other => other.id !== device.id || other === device || rank(device) < rank(other) || (rank(device) === rank(other) && found.indexOf(device) < found.indexOf(other))));
  for (const device of each) if (device.attached) ways.set(device.id, device.serial);
  return each;
}

/** Asks adb for a phone it reached by address and dropped (the network changed, a VPN came or went): adb looks for the paired ones by itself, never for these. Whether it is back. @param {string} adb @param {string} id @param {typeof run} [exec] */
export async function reconnectWireless(adb, id, exec = run) {
  const address = lastWifi.get(id) ?? id;
  if (!/^[\w.-]+:\d+$/.test(address)) return false;
  if (await connectPhone(adb, address, exec) !== 'done') return false;
  // The network may have given that address to another phone.
  if (address !== id && await phoneOf(adb, address, exec) !== id) return false;
  ways.set(id, address);
  return true;
}
