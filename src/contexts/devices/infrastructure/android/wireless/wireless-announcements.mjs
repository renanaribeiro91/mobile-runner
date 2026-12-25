// @ts-check
import { createSocket } from 'node:dgram';
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';

/** @typedef {{ name: string, address: string }} Heard */
/** @typedef {{ connect: Heard[], pairing: Heard[] }} Announced */

const MDNS = { host: '224.0.0.251', port: 5353 };
const SERVICES = { connect: '_adb-tls-connect', pairing: '_adb-tls-pairing' };
/** A phone with its screen off may miss the first question. */
const ASK_AT_MS = [0, 300, 700, 1200];
const LISTEN_MS = 2000;
/** After the first answer, how long the other phones have to give theirs. */
const OTHERS_MS = 200;
const SRV = 33;

const labels = (/** @type {string} */ name) => Buffer.concat([...name.split('.').map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])), Buffer.from([0])]);
/** One question per service, answered straight to whoever asked. */
const question = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]), ...Object.values(SERVICES).flatMap(service => [labels(`${service}._tcp.local`), Buffer.from([0, 12, 0x80, 1])])]);

/** @param {Buffer} packet @param {number} start @returns {{ parts: string[], end: number }} */
function readName(packet, start) {
  const parts = [];
  let at = start, end = 0;
  for (let steps = 0; steps < 64; steps++) {
    const size = packet.readUInt8(at);
    if (size >= 0xc0) { end ||= at + 2; at = packet.readUInt16BE(at) & 0x3fff; continue; }
    if (!size) return { parts, end: end || at + 1 };
    parts.push(packet.toString('utf8', at + 1, at + 1 + size));
    at += size + 1;
  }
  throw new RangeError('name');
}

/** The Android phones an mDNS answer announces, at the address it came from. A packet that is not one announces none. @param {Buffer} packet @param {string} host @returns {Announced} */
export function announcedIn(packet, host) {
  /** @type {Announced} */
  const found = { connect: [], pairing: [] };
  try {
    let at = 12;
    for (let left = packet.readUInt16BE(4); left > 0; left--) at = readName(packet, at).end + 4;
    for (let left = packet.readUInt16BE(6) + packet.readUInt16BE(8) + packet.readUInt16BE(10); left > 0; left--) {
      const { parts, end } = readName(packet, at);
      const service = /** @type {const} */ (['connect', 'pairing']).find(kind => parts[1] === SERVICES[kind]);
      // A record that says goodbye has no time to live.
      if (packet.readUInt16BE(end) === SRV && service && packet.readUInt32BE(end + 4)) found[service].push({ name: parts[0], address: `${host}:${packet.readUInt16BE(end + 14)}` });
      at = end + 10 + packet.readUInt16BE(end + 8);
    }
  } catch { /* cut or foreign packet: what was read before still counts */ }
  return found;
}

/**
 * Asks the local network which Android phones have Wi-Fi debugging on. The question leaves from this computer's address there, so a VPN does not take it. A phone answers whoever asked
 * or the whole network, so both are heard.
 * @param {{ from?: string, to?: { host: string, port: number }, listenMs?: number }} [options] @returns {Promise<Announced>}
 */
export function hearPhones({ from = lanInterface()?.address, to = MDNS, listenMs = LISTEN_MS } = {}) {
  if (!from) return Promise.resolve({ connect: [], pairing: [] });
  return new Promise(resolve => {
    /** @type {{ connect: Map<string, Heard>, pairing: Map<string, Heard> }} */
    const heard = { connect: new Map(), pairing: new Map() };
    const asker = createSocket('udp4'), network = createSocket({ type: 'udp4', reuseAddr: true });
    /** @type {ReturnType<typeof setTimeout>[]} */
    const timers = [];
    let closing = false;
    const done = () => {
      if (closing) return;
      closing = true;
      timers.forEach(clearTimeout);
      for (const socket of [asker, network]) try { socket.close(); } catch { /* it never opened */ }
      resolve({ connect: [...heard.connect.values()], pairing: [...heard.pairing.values()] });
    };
    for (const socket of [asker, network]) socket.on('message', (packet, { address }) => {
      const found = announcedIn(packet, address);
      for (const kind of /** @type {const} */ (['connect', 'pairing'])) for (const phone of found[kind]) heard[kind].set(phone.address, phone);
      if (found.connect.length || found.pairing.length) timers.push(setTimeout(done, OTHERS_MS));
    });
    asker.once('error', done);
    // Another program may hold the port: the direct answers are still heard.
    network.once('error', () => {});
    if (to === MDNS) network.bind(MDNS.port, () => { try { network.addMembership(MDNS.host, from); } catch { /* same */ } });
    asker.bind(0, from, () => {
      if (to === MDNS) asker.setMulticastInterface(from);
      for (const at of ASK_AT_MS) timers.push(setTimeout(() => asker.send(question, to.port, to.host, () => {}), at));
      timers.push(setTimeout(done, listenMs));
    });
  });
}
