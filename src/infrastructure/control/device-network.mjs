// @ts-check
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { lanInterface } from '../network/endpoint-resolver.mjs';

const NO_ROUTE = new Set(['EHOSTUNREACH', 'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EADDRNOTAVAIL']);

const ipv4 = (/** @type {string} */ address) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
/** @param {string} address @param {{ address: string, netmask: string }} lan */
const sameNetwork = (address, lan) => { const mask = ipv4(lan.netmask); return (ipv4(address) & mask) === (ipv4(lan.address) & mask); };

/**
 * The Bonjour name a Wi-Fi iPhone answers to on the local network (`<name>.local`), read from the `hostname` CoreDevice lists for it
 * (`<name>.coredevice.local`, which only CoreDevice resolves). @param {any} device one entry of `devicectl list devices`
 */
export function localHostnameOf(device) {
  const name = (device?.connectionProperties?.potentialHostnames ?? []).find((/** @type {string} */ item) => item.endsWith('.coredevice.local'));
  return name ? name.replace(/\.coredevice\.local$/, '.local') : undefined;
}

/** IPv4 first (it leaves from the LAN address, see `openNetworkPort`), then global IPv6; a link-local address needs an interface scope the lookup does not give. @param {string} hostname */
async function addressesOf(hostname, resolve = lookup) {
  const found = await resolve(hostname, { all: true }).catch(() => []);
  return found.filter(item => !item.address.toLowerCase().startsWith('fe80')).sort((a, b) => a.family - b.family).map(item => item.address).slice(0, 4);
}

/** @param {string} host @param {number} port @param {number} timeoutMs @param {string} [localAddress] @returns {Promise<import('node:net').Socket>} */
function tcp(host, port, timeoutMs, localAddress) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port, ...(localAddress ? { localAddress } : {}) });
    const timer = setTimeout(() => socket.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), timeoutMs);
    socket.once('connect', () => { clearTimeout(timer); socket.removeAllListeners('error'); resolve(socket); });
    socket.once('error', error => { clearTimeout(timer); socket.destroy(); reject(error); });
  });
}

/**
 * A plain TCP stream to a port of an iPhone that is only on the same Wi-Fi as this Mac (no cable, so no usbmuxd), at the address its Bonjour name gives.
 * An IPv4 connection to an address on the Mac's LAN leaves from the Mac's address there: macOS then sends it out of the Wi-Fi/Ethernet interface even when a VPN captures the LAN
 * in its routes (unpinned, it would go into the tunnel and never reach the phone). The error says whether the phone cannot be found on this network
 * at all (`DEVICE_NOT_CONNECTED`) or something answers badly there (`DEVICE_CONNECT_FAILED`: nothing listens yet, or the phone is asleep and drops packets).
 * `extra` lists addresses the phone itself was seen at (the Live Reload route's peers), tried first.
 * @param {{ hostname?: string, port: number, timeoutMs?: number, resolve?: typeof lookup, connect?: typeof tcp, local?: () => { address: string, netmask: string } | null, extra?: () => string[] }} options
 */
export async function openNetworkPort({ hostname, port, timeoutMs = 2000, resolve = lookup, connect = tcp, local = lanInterface, extra = () => [] }) {
  const seen = extra().map(address => address.replace(/^::ffff:/i, '')).filter(address => !/^(127\.|::1$|fe80)/i.test(address));
  const found = [...new Set([...seen, ...(hostname ? await addressesOf(hostname, resolve) : [])])];
  if (!found.length) throw new Error('DEVICE_NOT_CONNECTED');
  const source = local();
  let reached = false;
  for (const address of found) {
    try { return await connect(address, port, timeoutMs, source && net.isIPv4(address) && sameNetwork(address, source) ? source.address : undefined); } catch (error) { reached ||= !NO_ROUTE.has(/** @type {any} */ (error)?.code); }
  }
  throw new Error(reached ? 'DEVICE_CONNECT_FAILED' : 'DEVICE_NOT_CONNECTED');
}

/**
 * The stream to the agent on the iPhone: over the cable (usbmux) when the phone is plugged in, otherwise over Wi-Fi. Only when neither finds the phone
 * does it fail with `DEVICE_NOT_CONNECTED`; any other failure (nothing listening yet) is the first path that reached the phone.
 * @param {{ usb: () => Promise<import('node:net').Socket>, network: () => Promise<import('node:net').Socket> }} paths
 */
export async function openDeviceStream({ usb, network }) {
  try { return await usb(); } catch (error) { if (/** @type {any} */ (error)?.message !== 'DEVICE_NOT_CONNECTED') throw error; }
  return network();
}
