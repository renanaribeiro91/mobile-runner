// @ts-check
import { openNetworkPort } from '../../connection/network/device-network.mjs';
import { createPortForward } from '../../connection/command/port-forward.mjs';
import { hearPhones } from './wireless-announcements.mjs';

/**
 * How adb reaches an Android on the Wi-Fi. adb cannot say where a connection leaves from, and a VPN takes the local network into its tunnel, so a phone on the same Wi-Fi never answers it.
 * adb talks to a port of this computer instead, and each connection leaves to the phone from this computer's address on the phone's own network, as with an iPhone (`openNetworkPort`).
 */
/** @type {Map<string, ReturnType<typeof createPortForward>>} */
const ways = new Map();
/** @type {any} */
let connect;
let hear = hearPhones;

/** In the core, macOS allows the local network only to the window's process: connections leave from there and phones are heard there. @param {{ connect: any, hear: typeof hearPhones }} bridge */
export const leaveThrough = bridge => { connect = bridge.connect; hear = bridge.hear; };

/** The Android phones with Wi-Fi debugging on around this computer. */
export const phonesHeard = () => hear();

/** The address adb uses for the phone at this one; the same for as long as the Runner is open, with the VPN on or off. @param {string} address `ip:port` @param {{ network?: typeof openNetworkPort }} [deps] @returns {Promise<string>} */
export async function wifiWay(address, { network = openNetworkPort } = {}) {
  const at = address.lastIndexOf(':'), host = address.slice(0, at).replace(/^\[|\]$/g, ''), port = Number(address.slice(at + 1));
  if (/^127\./.test(host)) return address;
  let way = ways.get(address);
  if (!way) {
    way = createPortForward({ open: () => network({ port, connect, extra: () => [host] }) });
    ways.set(address, way);
    way.catch(() => ways.delete(address));
  }
  return `127.0.0.1:${(await way).port}`;
}
