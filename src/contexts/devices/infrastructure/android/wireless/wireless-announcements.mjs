// @ts-check
import { lanInterface } from '../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { neighbors } from '../../connection/network/neighbors.mjs';
import { forgetEars, mdnsEars } from '../../connection/network/mdns-ears.mjs';
import { question, recordsIn } from '../../connection/network/mdns-packet.mjs';
import { MDNS, PLACE } from '../../connection/network/mdns.constants.mjs';
import { SERVICES, ASK_AT_MS, LISTEN_MS, OTHERS_MS } from './wireless-announcements.constants.mjs';

/** @typedef {{ name: string, address: string }} Heard */
/** @typedef {{ connect: Heard[], pairing: Heard[] }} Announced */

const asking = question(Object.values(SERVICES));

/** The Android phones an mDNS answer announces, at the address it came from. A packet that is not one announces none. @param {Buffer} packet @param {string} host @returns {Announced} */
export function announcedIn(packet, host) {
  /** @type {Announced} */
  const found = { connect: [], pairing: [] };
  for (const { parts, type, seconds, data } of recordsIn(packet)) {
    const service = /** @type {const} */ (['connect', 'pairing']).find(kind => parts[1] === SERVICES[kind]);
    // A record that says goodbye has no time to live.
    if (type === PLACE && service && seconds && data.length >= 6) found[service].push({ name: parts[0], address: `${host}:${data.readUInt16BE(4)}` });
  }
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
      if (mine.hears.has(hear) && !mine.closed) mine.asker.send(asking, to.port, host, error => { if (error && host === to.host) forgetEars(mine); });
    };
    for (const at of ASK_AT_MS) timers.push(setTimeout(() => { ask(to.host); void near.then(hosts => hosts.forEach(ask)); }, at));
    timers.push(setTimeout(done, listenMs));
  });
}
