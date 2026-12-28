// @ts-check
import { createSocket } from 'node:dgram';
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { neighbors } from '../../connection/network/neighbors.mjs';
import { MDNS, SERVICES, ASK_AT_MS, DEAF_MS, TRADE_AGAIN_MS, TRADE_MOST_MS, LISTEN_MS, OTHERS_MS, SRV } from './wireless-announcements.constants.mjs';
import { encodedLabels } from '../../../../device-route/infrastructure/dns/dns-name.mjs';

/** @typedef {{ name: string, address: string }} Heard */
/** @typedef {{ connect: Heard[], pairing: Heard[] }} Announced */

const labels = (/** @type {string} */ name) => Buffer.concat([encodedLabels(name), Buffer.from([0])]);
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

/** @typedef {{ from: string, to: { host: string, port: number }, asker: import('node:dgram').Socket, network: import('node:dgram').Socket, ready: Promise<void>, joined: boolean, packets: number, hears: Set<(found: Announced) => void> }} Ears */
/** The one pair of sockets this program listens with. It stays open: macOS holds the whole program for up to 2 s when one that listens to the network closes. @type {Ears | undefined} */
let ears;
/** When a deaf pair may be traded for another. */
const trade = { after: 0, wait: TRADE_AGAIN_MS };

/** @param {Ears} old */
function forget(old) {
  if (ears === old) ears = undefined;
  for (const socket of [old.asker, old.network]) try { socket.close(); } catch { /* it never opened */ }
}

/** The open pair, or a new one when this computer's address changed. @param {string} from @param {Ears['to']} to @param {typeof createSocket} open @returns {Ears} */
function listening(from, to, open) {
  if (ears?.from === from && ears.to.host === to.host && ears.to.port === to.port) return ears;
  if (ears) forget(ears);
  const asker = open('udp4'), network = open({ type: 'udp4', reuseAddr: true });
  /** @type {Ears} */
  const mine = { from, to, asker, network, joined: false, packets: 0, hears: new Set(), ready: new Promise((resolve, reject) => {
    asker.once('error', reject);
    asker.bind(0, from, () => { if (to === MDNS) asker.setMulticastInterface(from); resolve(); });
  }) };
  ears = mine;
  asker.on('error', () => forget(mine));
  // Another program may hold the port: the direct answers are still heard.
  network.on('error', () => {});
  if (to === MDNS) network.bind(MDNS.port, () => { mine.joined = true; });
  for (const socket of [asker, network]) {
    socket.unref();
    socket.on('message', (packet, { address }) => { mine.packets++; const found = announcedIn(packet, address); for (const hear of mine.hears) hear(found); });
  }
  return mine;
}

/**
 * Asks the local network which Android phones have Wi-Fi debugging on. The question leaves from this computer's address there, so a VPN does not take it. A phone answers whoever asked
 * or the whole network, so both are heard. One that is saving power ignores the question made to the whole network and answers the one made to it, so the devices this computer knows are asked one by one too.
 * A pair of sockets can go deaf for good with no error (seen on macOS in an app just updated): it no longer hears even its own question, and is traded for another in the same search.
 * @param {{ from?: string, to?: { host: string, port: number }, listenMs?: number, known?: () => Promise<string[]>, again?: boolean, open?: typeof createSocket, now?: () => number }} [options] `again`: a person asked, so a deaf pair is traded now @returns {Promise<Announced>}
 */
export async function hearPhones({ from = lanInterface()?.address, to = MDNS, listenMs = LISTEN_MS, known = to === MDNS ? neighbors : async () => [], again = false, open = createSocket, now = Date.now } = {}) {
  /** @type {{ connect: Map<string, Heard>, pairing: Map<string, Heard> }} */
  const heard = { connect: new Map(), pairing: new Map() };
  const all = () => ({ connect: [...heard.connect.values()], pairing: [...heard.pairing.values()] });
  if (!from) return all();
  let mine = listening(from, to, open);
  /** Whether the pair can be used. */
  const prepare = async () => {
    try { await mine.ready; } catch { return false; }
    // A Wi-Fi that went away and came back with the same address left the group: joining twice costs nothing.
    if (to === MDNS) try { mine.network.addMembership(MDNS.host, from); } catch { /* already in it, or the port is not ours */ }
    return true;
  };
  if (!await prepare()) return all();
  const before = mine.packets;
  return new Promise(resolve => {
    /** @type {ReturnType<typeof setTimeout>[]} */
    const timers = [];
    const done = () => { timers.forEach(clearTimeout); mine.hears.delete(hear); resolve(all()); };
    const hear = (/** @type {Announced} */ found) => {
      for (const kind of /** @type {const} */ (['connect', 'pairing'])) for (const phone of found[kind]) heard[kind].set(phone.address, phone);
      if (found.connect.length || found.pairing.length) timers.push(setTimeout(done, OTHERS_MS));
    };
    mine.hears.add(hear);
    const near = known().catch(() => /** @type {string[]} */ ([]));
    const ask = (/** @type {string} */ host) => {
      // A way out that no longer exists: the next search opens another.
      if (mine.hears.has(hear) && ears === mine) mine.asker.send(question, to.port, host, error => { if (error && host === to.host && ears === mine) forget(mine); });
    };
    const askAll = () => { ask(to.host); void near.then(hosts => hosts.forEach(ask)); };
    for (const at of ASK_AT_MS) timers.push(setTimeout(askAll, at));
    timers.push(setTimeout(async () => {
      if (mine.packets > before) { trade.after = 0; trade.wait = TRADE_AGAIN_MS; return; }
      if (!mine.joined || ears !== mine || (!again && now() < trade.after)) return;
      trade.after = now() + trade.wait; trade.wait = Math.min(trade.wait * 2, TRADE_MOST_MS);
      mine.hears.delete(hear); forget(mine);
      mine = listening(from, to, open); mine.hears.add(hear);
      if (await prepare()) askAll();
    }, DEAF_MS));
    timers.push(setTimeout(done, listenMs));
  });
}
