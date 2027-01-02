// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { openNetworkPort, takenByVpn } from '../../connection/network/device-network.mjs';
import { createPortForward } from '../../connection/command/port-forward.mjs';
import { DIRECT_MS } from './wifi-way.constants.mjs';
import { hearPhones } from './wireless-announcements.mjs';

/**
 * How adb reaches an Android on the Wi-Fi: straight to the phone, or through a bridge when it cannot. A VPN takes the local network into its tunnel and adb cannot say where a
 * connection leaves from, so there it talks to a port of this computer, and each connection leaves to the phone from this computer's address on the phone's own network (`openNetworkPort`).
 * A bridge exists only while it reaches the phone: adb lists one that does not as a phone without connection, and asks for it forever.
 */
/** @typedef {'done' | 'refused' | 'unreachable'} Answer */
/** The bridge of each phone address. @type {Map<string, Awaited<ReturnType<typeof createPortForward>> & { at: string }>} */
const bridges = new Map();
/** @type {any} */
let connect;
let hear = hearPhones;

/** In the core, macOS allows the local network only to the window's process: connections leave from there and phones are heard there. @param {{ connect: any, hear: typeof hearPhones }} bridge */
export const leaveThrough = bridge => { connect = bridge.connect; hear = bridge.hear; };

/** The Android phones with Wi-Fi debugging on around this computer. */
export const phonesHeard = () => hear();

/** @param {string} address `ip:port` @param {typeof openNetworkPort} network */
async function openBridge(address, network) {
  const at = address.lastIndexOf(':'), host = address.slice(0, at).replace(/^\[|\]$/g, ''), port = Number(address.slice(at + 1));
  const open = () => network({ port, connect, extra: () => [host] });
  (await open()).destroy();
  const forward = await createPortForward({ open });
  const bridge = { ...forward, at: `127.0.0.1:${forward.port}` };
  bridges.set(address, bridge);
  return bridge;
}

/** @param {string} address */
async function closeBridge(address) {
  const bridge = bridges.get(address);
  bridges.delete(address);
  await bridge?.close();
}

/**
 * Does something with the phone at this address by the way that reaches it now, and says which one did it (`at`). A phone that answered no is not asked again by the other way.
 * @param {string} address `ip:port` @param {(address: string) => Promise<Answer>} attempt @param {{ network?: typeof openNetworkPort, taken?: (host: string) => Promise<boolean> }} [deps] @returns {Promise<{ result: Answer, at?: string }>}
 */
export async function overWifi(address, attempt, { network = openNetworkPort, taken = takenByVpn } = {}) {
  const open = bridges.get(address);
  if (open) {
    if (await attempt(open.at) === 'done') return { result: 'done', at: open.at };
    await closeBridge(address);
  }
  // Under a VPN the direct way never answers: the bridge goes first.
  const bridged = await taken(address.slice(0, address.lastIndexOf(':'))) ? await openBridge(address, network).catch(() => undefined) : undefined;
  if (bridged) {
    const result = await attempt(bridged.at);
    if (result === 'done') return { result, at: bridged.at };
    await closeBridge(address);
    return { result };
  }
  const direct = attempt(address);
  const early = await Promise.race([direct, delay(DIRECT_MS, undefined, { ref: false })]);
  if (early === 'done') return { result: early, at: address };
  if (early === 'refused') return { result: early };
  const bridge = await openBridge(address, network).catch(() => undefined);
  const result = bridge ? await attempt(bridge.at) : await direct;
  if (result === 'done') return { result, at: bridge?.at ?? address };
  await closeBridge(address);
  return { result };
}

/** The phone's own address behind a bridge; any other address is already it. @param {string} at */
export const behindBridge = at => [...bridges].find(([, bridge]) => bridge.at === at)?.[0] ?? at;

/** Takes the bridges adb lost out of its list, so the phone is looked for again where it is now. @param {() => Promise<string>} list what `adb devices` says; not asked with no bridge open @param {(address: string) => Promise<unknown>} forget */
export async function dropBrokenWays(list, forget) {
  if (!bridges.size) return;
  const listed = await list();
  await Promise.all([...bridges].filter(([, { at }]) => listed.includes(`${at}\toffline`)).map(async ([address, { at }]) => { await closeBridge(address); await forget(at); }));
}

/** Whether adb already has the phone at this address, by either way. @param {string} listed @param {string} address */
export const reachedNow = (listed, address) => [address, bridges.get(address)?.at].some(at => at && listed.includes(`${at}\tdevice`));
