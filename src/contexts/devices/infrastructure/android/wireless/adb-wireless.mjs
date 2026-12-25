// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../../connection/device-command.mjs';
import { phonesHeard, wifiWay } from './wifi-way.mjs';

const ASK_MS = 500;
/** A phone is heard within a second or two; one that just left the cable takes a little more. */
const LOOK_TRIES = 4;
/** Asking more often finds nothing new and only costs the network. */
const AGAIN_MS = 5000;

/** @typedef {import('./wireless-announcements.mjs').Heard} Heard */
/**
 * Listens for the Android phones on the Wi-Fi while `use` runs. Not through adb: a new one takes seconds to hear anything, and the one that holds the phones goes deaf when the network changes.
 * @template T @param {(heard: (service: 'pairing' | 'connect') => Promise<Heard[]>) => Promise<T>} use @returns {Promise<T>}
 */
export function listenWireless(use) {
  /** Both services come in one answer: asking for them together asks the network once. @type {ReturnType<typeof phonesHeard> | undefined} */
  let asking;
  return use(async service => {
    asking ??= phonesHeard().finally(() => { asking = undefined; });
    return (await asking)[service];
  });
}

/** @type {Promise<void> | undefined} */
let looking;
let lookedAt = Number.NEGATIVE_INFINITY;
/** What the last look found of phones this computer cannot use yet. */
let nearby = { asking: false, refused: false };

/**
 * How far an Android phone on the Wi-Fi got: showing its code now (`code`), with Wi-Fi debugging on and this computer not let in (`allow`), or no sign of one (`none`). It answers at once and keeps looking.
 * @param {string} adb @param {Parameters<typeof findWireless>[1]} [deps] @returns {'code' | 'allow' | 'none'}
 */
export function wirelessStep(adb, deps) {
  void findWireless(adb, deps);
  return nearby.asking ? 'code' : nearby.refused ? 'allow' : 'none';
}

/** Connects adb to every phone on the Wi-Fi that already let this computer in; one that did not refuses by itself and shows nothing. @param {string} adb @param {{ exec?: typeof run, listen?: typeof listenWireless, wait?: (ms: number) => Promise<unknown>, now?: () => number, way?: typeof wifiWay }} [deps] */
export function findWireless(adb, { exec = run, listen = listenWireless, wait = delay, now = Date.now, way = wifiWay } = {}) {
  if (looking) return looking;
  if (now() - lookedAt < AGAIN_MS) return Promise.resolve();
  looking = listen(async heard => {
    const asked = new Set();
    const seen = { asking: false, refused: false };
    for (let tries = 0; tries < LOOK_TRIES; tries++) {
      if (tries) await wait(ASK_MS);
      const [open, asking] = await Promise.all([heard('connect'), heard('pairing')]);
      if (asking.length) { seen.asking = true; nearby = { ...nearby, asking: true }; }
      const fresh = open.filter(({ address }) => !asked.has(address));
      if (!fresh.length) continue;
      const known = await exec(adb, ['devices'], 5000).catch(() => '');
      await Promise.all(fresh.map(async ({ name, address }) => {
        asked.add(address);
        const here = await way(address);
        if (known.includes(`${here}\tdevice`) || new RegExp(`^${name}\\..*\\tdevice$`, 'm').test(known) || await connectPhone(adb, here, exec)) return;
        seen.refused = true; nearby = { ...nearby, refused: true };
      }));
    }
    nearby = seen;
  }).catch(() => {}).finally(() => { looking = undefined; lookedAt = now(); });
  return looking;
}

/** Whether the phone at this address let this computer in; a refused one is not left in adb's list. @param {string} adb @param {string} address @param {typeof run} [exec] */
export async function connectPhone(adb, address, exec = run) {
  if (/\bconnected to\b/.test(await exec(adb, ['connect', address], 8000).catch(() => ''))) return true;
  await exec(adb, ['disconnect', address], 5000).catch(() => {});
  return false;
}
