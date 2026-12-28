// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../../connection/command/device-command.mjs';
import { dropBrokenWays, overWifi, phonesHeard, reachedNow } from './wifi-way.mjs';
import { ASK_MS, LOOK_TRIES, AGAIN_MS } from './adb-wireless.constants.mjs';

/** @typedef {import('./wireless-announcements.mjs').Heard} Heard */
/**
 * Listens for the Android phones on the Wi-Fi while `use` runs. Not through adb: a new one takes seconds to hear anything, and the one that holds the phones goes deaf when the network changes.
 * @template T @param {(heard: (service: 'pairing' | 'connect') => Promise<Heard[]>) => Promise<T>} use @param {{ again?: boolean }} [how] @returns {Promise<T>}
 */
export function listenWireless(use, how) {
  /** Both services come in one answer: asking for them together asks the network once. @type {ReturnType<typeof phonesHeard> | undefined} */
  let asking;
  return use(async service => {
    asking ??= phonesHeard(how).finally(() => { asking = undefined; });
    return (await asking)[service];
  });
}

/** @type {Promise<void> | undefined} */
let looking;
let lookedAt = Number.NEGATIVE_INFINITY;
/** What the last look found of phones this computer cannot use yet. */
let nearby = { asking: false, refused: false, blocked: false };

/**
 * How far an Android phone on the Wi-Fi got: showing its code now (`code`), with Wi-Fi debugging on and this computer not let in (`allow`), announced there and out of this computer's reach (`blocked`), or no sign of one (`none`). It answers at once and keeps looking.
 * @param {string} adb @param {Parameters<typeof findWireless>[1]} [deps] @returns {'code' | 'allow' | 'blocked' | 'none'}
 */
export function wirelessStep(adb, deps) {
  void findWireless(adb, deps);
  return nearby.asking ? 'code' : nearby.refused ? 'allow' : nearby.blocked ? 'blocked' : 'none';
}

/** Connects adb to every phone on the Wi-Fi that already let this computer in; one that did not refuses by itself and shows nothing. @param {string} adb @param {{ exec?: typeof run, listen?: typeof listenWireless, wait?: (ms: number) => Promise<unknown>, now?: () => number, way?: typeof overWifi, again?: boolean }} [deps] `again`: a person asked, so it looks now */
export function findWireless(adb, { exec = run, listen = listenWireless, wait = delay, now = Date.now, way = overWifi, again = false } = {}) {
  if (looking) return looking;
  if (!again && now() - lookedAt < AGAIN_MS) return Promise.resolve();
  looking = listen(async heard => {
    const asked = new Set();
    const seen = { asking: false, refused: false, blocked: false };
    await dropBrokenWays(() => exec(adb, ['devices'], 5000).catch(() => ''), at => disconnect(adb, at, exec));
    for (let tries = 0; tries < LOOK_TRIES; tries++) {
      if (tries) await wait(ASK_MS);
      const [open, asking] = await Promise.all([heard('connect'), heard('pairing')]);
      if (asking.length) { seen.asking = true; nearby = { ...nearby, asking: true }; }
      const fresh = open.filter(({ address }) => !asked.has(address));
      if (!fresh.length) continue;
      const known = await exec(adb, ['devices'], 5000).catch(() => '');
      await Promise.all(fresh.map(async ({ name, address }) => {
        asked.add(address);
        if (reachedNow(known, address) || new RegExp(`^${name}\\..*\\tdevice$`, 'm').test(known)) return;
        const { result } = await way(address, at => connectPhone(adb, at, exec));
        if (result === 'done') return;
        const lack = result === 'refused' ? 'refused' : 'blocked';
        seen[lack] = true; nearby = { ...nearby, [lack]: true };
      }));
    }
    nearby = seen;
  }, { again }).catch(() => {}).finally(() => { looking = undefined; lookedAt = now(); });
  return looking;
}

const disconnect = (/** @type {string} */ adb, /** @type {string} */ address, /** @type {typeof run} */ exec) => exec(adb, ['disconnect', address], 5000).catch(() => {});

/**
 * Connects adb to the phone at this address. One that did not let this computer in or did not answer is not left in adb's list. adb quotes the address only when nothing answered there.
 * @param {string} adb @param {string} address @param {typeof run} [exec] @returns {Promise<import('./wifi-way.mjs').Answer>}
 */
export async function connectPhone(adb, address, exec = run) {
  const said = await exec(adb, ['connect', address], 8000).catch(() => '');
  if (/\bconnected to\b/.test(said)) return 'done';
  await disconnect(adb, address, exec);
  return /failed to (?:authenticate|connect) to [^']/.test(said) ? 'refused' : 'unreachable';
}
