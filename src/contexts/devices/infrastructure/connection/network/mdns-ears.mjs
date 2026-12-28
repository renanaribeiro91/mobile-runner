// @ts-check
import { createSocket } from 'node:dgram';
import { MDNS } from './mdns.constants.mjs';

/** @typedef {(packet: Buffer, host: string) => void} Hear */
/** @typedef {{ from: string, to: { host: string, port: number }, asker: import('node:dgram').Socket, network: import('node:dgram').Socket, ready: Promise<void>, closed: boolean, hears: Set<Hear>, join: () => void }} Ears */
/** The one pair of sockets this program talks to the local network's names with. It stays open: macOS holds the whole program for up to 2 s when one that listens to the network closes. @type {Ears | undefined} */
let ears;

/** @param {Ears} old */
export function forgetEars(old) {
  if (ears === old) ears = undefined;
  old.closed = true;
  for (const socket of [old.asker, old.network]) try { socket.close(); } catch { /* it never opened */ }
}

/** The open pair, or a new one when this computer's address changed; whoever was listening goes on in the new one. @param {string} from @param {Ears['to']} [to] @returns {Ears} */
export function mdnsEars(from, to = MDNS) {
  if (ears?.from === from && ears.to.host === to.host && ears.to.port === to.port) return ears;
  const hears = ears?.hears ?? new Set();
  if (ears) forgetEars(ears);
  const asker = createSocket('udp4'), network = createSocket({ type: 'udp4', reuseAddr: true });
  /** @type {Ears} */
  const mine = { from, to, asker, network, hears, closed: false,
    // A Wi-Fi that went away and came back with the same address left the group: joining twice costs nothing.
    join() { if (to === MDNS) try { network.addMembership(MDNS.host, from); } catch { /* already in it, or the port is not ours */ } },
    ready: new Promise((resolve, reject) => {
      asker.once('error', reject);
      asker.bind(0, from, () => { if (to === MDNS) asker.setMulticastInterface(from); resolve(); });
    }) };
  ears = mine;
  asker.on('error', () => forgetEars(mine));
  // Another program may hold the port: the direct answers are still heard.
  network.on('error', () => {});
  // What this computer announces leaves from here: a name told from another port is ignored.
  if (to === MDNS) network.bind(MDNS.port, () => { try { network.setMulticastInterface(from); } catch { /* the address is gone */ } });
  for (const socket of [asker, network]) {
    socket.unref();
    socket.on('message', (packet, { address }) => { for (const hear of mine.hears) hear(packet, address); });
  }
  return mine;
}
