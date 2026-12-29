// @ts-check
import { lanInterface } from '../../../../../device-route/infrastructure/dns/endpoint-resolver.mjs';
import { mdnsEars } from '../../../connection/network/mdns-ears.mjs';
import { question, recordsIn } from '../../../connection/network/mdns-packet.mjs';
import { MDNS, PLACE } from '../../../connection/network/mdns.constants.mjs';
import { NAME_MS, PRODUCT } from './airplay-identity.constants.mjs';

/** The first name nobody uses: the product alone, then with 2, 3… @param {Iterable<string>} taken */
export function freeName(taken) {
  const used = new Set(taken);
  let name = PRODUCT;
  for (let next = 2; used.has(name); next++) name = `${PRODUCT} ${next}`;
  return name;
}

/**
 * The name of this computer in the iPhone's list, told by `onName` once it is known that nobody else on the network uses it, and again if somebody who does arrives later: then the one with the
 * higher address changes, so only one of the two does.
 * @param {{ mac: string, onName: (name: string) => void, to?: { host: string, port: number }, address?: () => string | undefined, waitMs?: number }} options
 */
export function watchReceiverName({ mac, onName, to = MDNS, address = () => lanInterface()?.address, waitMs = NAME_MS }) {
  const id = mac.replaceAll(':', ''), from = address();
  /** @type {Map<string, string>} */
  const others = new Map();
  let name = '';
  const choose = () => { name = freeName(others.values()); onName(name); };
  const hear = (/** @type {Buffer} */ packet) => {
    for (const { parts, type, seconds } of recordsIn(packet)) {
      if (type !== PLACE || parts[1] !== '_raop') continue;
      const at = parts[0].indexOf('@'), other = parts[0].slice(0, at);
      if (at < 0 || other === id) continue;
      if (seconds) others.set(other, parts[0].slice(at + 1)); else others.delete(other);
      if (name && others.get(other) === name && other < id) choose();
    }
  };
  const ears = from ? mdnsEars(from, to) : undefined;
  ears?.hears.add(hear);
  ears?.ready.then(() => { ears.join(); if (!ears.closed) ears.asker.send(question(['_raop']), to.port, to.host, () => {}); }, () => {});
  const timer = setTimeout(choose, waitMs);
  timer.unref();
  return { stop() { clearTimeout(timer); ears?.hears.delete(hear); } };
}
