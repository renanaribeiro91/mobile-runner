// @ts-check
import { lookup } from 'node:dns/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { openNetworkPort } from '../network/device-network.mjs';
import { ANSWER_MS, SILENCES } from './wifi-presence.constants.mjs';

/** Where a phone answers on the Wi-Fi: a name or an address, and a port it keeps open. @typedef {{ host: string, port: number }} Place */

/** Each name is asked to the network again, because a phone that comes back may have another address, and once at a time: a name nobody answers to holds a thread for seconds. @type {Map<string, Promise<any>>} */
const asking = new Map();
function addressNow(/** @type {string} */ name) {
  const asked = asking.get(name) ?? lookup(name, { all: true }).finally(() => asking.delete(name));
  asking.set(name, asked);
  return asked;
}

/** Whether something answers there now; the connection is closed at once. @param {Place} place @param {any} connect @returns {Promise<boolean>} */
export async function answersAt({ host, port }, connect, network = openNetworkPort) {
  const opened = network({ hostname: host, port, timeoutMs: ANSWER_MS, connect, resolve: /** @type {any} */ ((/** @type {string} */ name) => addressNow(name)) }).then(socket => { socket.destroy(); return true; }, () => false);
  return Promise.race([opened, delay(ANSWER_MS * 1.5, false, { ref: false })]);
}

/**
 * Whether the phones a tool lists on the Wi-Fi are still there. The tools take long to notice one that left: adb about 10 s and CoreDevice more than 40 s (measured on a real iPhone), so each phone is asked directly.
 * Only one that answered in this network can be missed: a network that does not let this computer ask says nothing about the phone. One that left is back when it answers, not when a tool lists it again.
 * @param {{ answers: (place: Place) => Promise<boolean>, network: () => string | null }} deps `network`: this computer's address there
 */
export function createWifiPresence({ answers, network }) {
  /** @type {Map<string, 'here' | 'gone'>} */
  const known = new Map();
  /** Who asks while a phone is being asked gets the same answer. @type {Map<string, Promise<boolean>>} */
  const pending = new Map();
  let here = network();
  /** @param {{ id: string, place?: Place }} phone */
  async function gone({ id, place }) {
    if (!place) return false;
    for (let left = known.get(id) === 'here' ? SILENCES : 1; left; left--) if (await answers(place)) { known.set(id, 'here'); return false; }
    if (!known.has(id)) return false;
    known.set(id, 'gone');
    return true;
  }
  /** The ids, of the phones listed now, of the ones that left. @param {{ id: string, place?: Place }[]} phones @returns {Promise<Set<string>>} */
  return async phones => {
    const now = network();
    if (now !== here) { here = now; known.clear(); }
    for (const id of known.keys()) if (!phones.some(phone => phone.id === id)) known.set(id, 'gone');
    const left = await Promise.all(phones.map(phone => {
      const asked = pending.get(phone.id) ?? gone(phone).finally(() => pending.delete(phone.id));
      pending.set(phone.id, asked);
      return asked;
    }));
    return new Set(phones.filter((_, at) => left[at]).map(phone => phone.id));
  };
}
