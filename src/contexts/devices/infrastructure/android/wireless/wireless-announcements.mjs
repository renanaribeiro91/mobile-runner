// @ts-check
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { neighbors } from '../../connection/network/neighbors.mjs';
import { forgetEars, mdnsEars } from '../../connection/network/mdns-ears.mjs';
import { readName } from '../../connection/network/mdns-packet.mjs';
import { MDNS, PLACE } from '../../connection/network/mdns.constants.mjs';
import { SERVICES, ASK_AT_MS, LISTEN_MS, OTHERS_MS } from './wireless-announcements.constants.mjs';
import { encodedLabels } from '../../../../device-route/infrastructure/dns/dns-name.mjs';

/** @typedef {{ name: string, address: string }} Heard */
/** @typedef {{ connect: Heard[], pairing: Heard[] }} Announced */

const labels = (/** @type {string} */ name) => Buffer.concat([encodedLabels(name), Buffer.from([0])]);
/** One question per service, answered straight to whoever asked. */
const question = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]), ...Object.values(SERVICES).flatMap(service => [labels(`${service}._tcp.local`), Buffer.from([0, 12, 0x80, 1])])]);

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
      if (packet.readUInt16BE(end) === PLACE && service && packet.readUInt32BE(end + 4)) found[service].push({ name: parts[0], address: `${host}:${packet.readUInt16BE(end + 14)}` });
      at = end + 10 + packet.readUInt16BE(end + 8);
    }
  } catch { /* cut or foreign packet: what was read before still counts */ }
  return found;
}

/**
 * Asks the local network which Android phones have Wi-Fi debugging on. The question leaves from this computer's address there, so a VPN does not take it. A phone answers whoever asked
 * or the whole network, so both are heard. One that is saving power ignores the question made to the whole network and answers the one made to it, so the devices this computer knows are asked one by one too.
 * @param {{ from?: string, to?: { host: string, port: number }, listenMs?: number, known?: () => Promise<string[]> }} [options] @returns {Promise<Announced>}
 */
export async function hearPhones({ from = lanInterface()?.address, to = MDNS, listenMs = LISTEN_MS, known = to === MDNS ? neighbors : async () => [] } = {}) {
  /** @type {{ connect: Map<string, Heard>, pairing: Map<string, Heard> }} */
  const heard = { connect: new Map(), pairing: new Map() };
  const all = () => ({ connect: [...heard.connect.values()], pairing: [...heard.pairing.values()] });
  if (!from) return all();
  const mine = mdnsEars(from, to);
  try { await mine.ready; } catch { return all(); }
  mine.join();
  return new Promise(resolve => {
    /** @type {ReturnType<typeof setTimeout>[]} */
    const timers = [];
    const done = () => { timers.forEach(clearTimeout); mine.hears.delete(hear); resolve(all()); };
    const hear = (/** @type {Buffer} */ packet, /** @type {string} */ host) => {
      const found = announcedIn(packet, host);
      for (const kind of /** @type {const} */ (['connect', 'pairing'])) for (const phone of found[kind]) heard[kind].set(phone.address, phone);
      if (found.connect.length || found.pairing.length) timers.push(setTimeout(done, OTHERS_MS));
    };
    mine.hears.add(hear);
    const near = known().catch(() => /** @type {string[]} */ ([]));
    const ask = (/** @type {string} */ host) => {
      // A way out that no longer exists: the next search opens another.
      if (mine.hears.has(hear) && !mine.closed) mine.asker.send(question, to.port, host, error => { if (error && host === to.host) forgetEars(mine); });
    };
    for (const at of ASK_AT_MS) timers.push(setTimeout(() => { ask(to.host); void near.then(hosts => hosts.forEach(ask)); }, at));
    timers.push(setTimeout(done, listenMs));
  });
}
