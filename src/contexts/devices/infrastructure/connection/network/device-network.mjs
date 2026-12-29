// @ts-check
import { createSocket } from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import { lookup } from 'node:dns/promises';
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { NO_ROUTE } from './device-network.constants.mjs';

const ipv4 = (/** @type {string} */ address) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
/** @param {string} address @param {{ address: string, netmask: string }} lan */
export const sameNetwork = (address, lan) => { const mask = ipv4(lan.netmask); return (ipv4(address) & mask) === (ipv4(lan.address) & mask); };

/**
 * The Mac's address a connection to the phone leaves from: the LAN one for an IPv4 there, the Mac's end of the tunnel for the phone's address in it. With a VPN on, macOS
 * keeps the routes of both to their own interface, and a connection that does not say where it leaves from finds no route (proved on a real iPhone under GlobalProtect).
 * @param {string} address @param {{ address: string, netmask: string } | null} lan @param {ReturnType<typeof os.networkInterfaces>} interfaces
 */
export function sourceFor(address, lan, interfaces) {
  if (net.isIPv4(address)) return lan && sameNetwork(address, lan) ? lan.address : undefined;
  const prefix = /^(f[cd][0-9a-f:]*?)::/i.exec(address)?.[1];
  return prefix ? Object.values(interfaces).flat().find(item => item?.family === 'IPv6' && item.address.startsWith(`${prefix}::`))?.address : undefined;
}

/** Whether a VPN takes the connections to this address of the local network when they do not say where they leave from. The system answers from its routes: nothing is sent. @param {string} address @param {{ address: string, netmask: string } | null} [lan] @returns {Promise<boolean>} */
export function takenByVpn(address, lan = lanInterface()) {
  if (!net.isIPv4(address) || !lan || !sameNetwork(address, lan)) return Promise.resolve(false);
  return new Promise(resolve => {
    const socket = createSocket('udp4');
    const done = (/** @type {boolean} */ taken) => { try { socket.close(); } catch { /* it never opened */ } resolve(taken); };
    socket.once('error', () => done(false));
    socket.connect(9, address, () => done(socket.address().address !== lan.address));
  });
}

/**
 * The Bonjour name a Wi-Fi iPhone answers to on the local network (`<name>.local`), read from the `hostname` CoreDevice lists for it
 * (`<name>.coredevice.local`, which only CoreDevice resolves). @param {any} device one entry of `devicectl list devices`
 */
export function localHostnameOf(device) {
  const name = (device?.connectionProperties?.potentialHostnames ?? []).find((/** @type {string} */ item) => item.endsWith('.coredevice.local'));
  return name ? name.replace(/\.coredevice\.local$/, '.local') : undefined;
}

/**
 * The address the iPhone has inside the tunnel CoreDevice keeps to it (the one Xcode uses), over the cable or the Wi-Fi alike: it needs no Local Network
 * permission and no route through the LAN, so a VPN or a denied permission does not cut it. @param {any} device one entry of `devicectl list devices`
 */
export function tunnelAddressOf(device) {
  const { tunnelState, tunnelIPAddress } = device?.connectionProperties ?? {};
  return tunnelState === 'connected' && net.isIP(tunnelIPAddress ?? '') ? tunnelIPAddress : undefined;
}

/** @typedef {Promise<string[]>} Found */
/** What each resolver answered per name: one lookup serves every forwarded connection (an mDNS lookup holds a libuv thread for seconds, so one per connection starves the process). @type {WeakMap<Function, Map<string, Found>>} */
const known = new WeakMap();

/** IPv4 first (it leaves from the LAN address, see `openNetworkPort`), then global IPv6; a link-local address needs an interface scope the lookup does not give. `fresh` asks the network again (the phone changed address). @param {string} hostname */
function addressesOf(hostname, resolve = lookup, fresh = false) {
  let book = known.get(resolve);
  if (!book) known.set(resolve, book = new Map());
  const cached = book.get(hostname);
  if (cached && !fresh) return cached;
  const pending = Promise.resolve(resolve(hostname, { all: true })).catch(() => []).then(found => found.filter(item => !item.address.toLowerCase().startsWith('fe80'))
    .sort((a, b) => a.family - b.family).map(item => item.address).slice(0, 4));
  book.set(hostname, pending);
  void pending.then(list => { if (!list.length && book.get(hostname) === pending) book.delete(hostname); });
  return pending;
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
 * Each connection leaves from the Mac's address on the phone's own network (`sourceFor`), so a VPN does not take it. The error says whether the phone cannot be found on this network
 * at all (`DEVICE_NOT_CONNECTED`) or something answers badly there (`DEVICE_CONNECT_FAILED`: nothing listens yet, or the phone is asleep and drops packets).
 * `extra` lists addresses the phone itself was seen at (the Live Reload route's peers), tried first.
 * @param {{ hostname?: string, port: number, timeoutMs?: number, resolve?: typeof lookup, connect?: typeof tcp, local?: () => { address: string, netmask: string } | null, extra?: () => string[], interfaces?: typeof os.networkInterfaces }} options
 */
export async function openNetworkPort({ hostname, port, timeoutMs = 2000, resolve = lookup, connect = tcp, local = lanInterface, extra = () => [], interfaces = os.networkInterfaces }) {
  const seen = extra().map(address => address.replace(/^::ffff:/i, '')).filter(address => !/^(127\.|::1$|fe80)/i.test(address));
  const source = local();
  let reached = false;
  const reach = async (/** @type {string[]} */ found) => {
    for (const address of found) {
      try { return await connect(address, port, timeoutMs, sourceFor(address, source, interfaces())); } catch (error) { reached ||= !NO_ROUTE.has(/** @type {any} */ (error)?.code); }
    }
  };
  const named = hostname ? await addressesOf(hostname, resolve) : [];
  const tried = [...new Set([...seen, ...named])];
  const stream = tried.length ? await reach(tried) : undefined;
  if (stream) return stream;
  // No route to the remembered addresses (a phone that answers badly keeps its address): it may have a new one, so ask the network once more.
  const renewed = hostname && !reached ? (await addressesOf(hostname, resolve, true)).filter(address => !tried.includes(address)) : [];
  const second = renewed.length ? await reach(renewed) : undefined;
  if (second) return second;
  if (!tried.length && !renewed.length) throw new Error('DEVICE_NOT_CONNECTED');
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
