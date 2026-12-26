// @ts-check
import { watchPhones } from './adb-watch.mjs';
import { createDeviceNames } from '../identity/device-names.mjs';
import { createIphoneReader } from '../list/iphone-reader.mjs';
import { watchUsbmux } from './usbmux-watch.mjs';

/**
 * One shared view of the physical phones plugged into or reachable from this computer. It runs only while someone subscribes:
 * adb and usbmuxd announce changes (no polling), and the slower `iphones()` read (devicectl, a spawn) runs on an event, on `refresh()`, or on a long
 * interval for phones that are only on the Wi-Fi and so announce nothing.
 * A phone that turns its Wi-Fi debugging on announces it only on the network: `wireless()` looks for it while someone watches, and adb then tells it is here.
 * Emulators (from the same adb stream) and booted Simulators (`simulators()`, read with the phones) are not part of the view the agents see, but turning one on or off is a change
 * the device pickers must hear, so it makes the listeners hear again with the same view.
 * @param {{ platform?: NodeJS.Platform, adb: () => Promise<string | null>, iphones: () => Promise<any[] | null>, simulators?: () => Promise<string[] | null>, wireless?: () => Promise<void>, wirelessMs?: number, identity: (serial: string) => Promise<{ manufacturer: string | null, model: string | null } | null>,
 *   androidWatch?: typeof import('./adb-watch.mjs').watchAdb, usbmuxWatch?: typeof watchUsbmux, slowMs?: number, settleMs?: number, identityRetryMs?: number }} deps
 */
export function createDeviceWatch({ platform = process.platform, adb, iphones, simulators = async () => null, wireless = async () => {}, wirelessMs = 10000, identity, androidWatch = watchPhones, usbmuxWatch = watchUsbmux, slowMs = 30000, settleMs = 400, identityRetryMs = 30000 }) {
  /** The platforms each listener needs: only those are read. @type {Map<(view: { android: any[] | null, ios: any[] | null }) => void, Set<string>>} */
  const listeners = new Map();
  const wanted = () => new Set([...listeners.values()].flatMap(platforms => [...platforms]));
  /** @type {string} */ let running = '';
  /** @type {{ serial: string, state: string }[] | null} */ let android = null;
  /** @type {any[] | null} */ let ios = null;
  /** @type {string[] | null} */ let booted = null;
  let adbWatch; let muxWatch; /** @type {ReturnType<typeof setTimeout> | undefined} */ let wirelessTimer; let generation = 0;
  let adbStreams = 0;
  const names = createDeviceNames({ identity, retryMs: identityRetryMs, connected: serial => Boolean(android?.some(item => item.serial === serial && item.state === 'device')), onName: () => emit() });
  const snapshot = () => ({
    android: android?.filter(item => !item.serial.startsWith('emulator-')).map(item => ({ ...item, manufacturer: names.of(item.serial)?.manufacturer ?? null, model: names.of(item.serial)?.model ?? null })) ?? null,
    ios,
  });
  let last = '';
  const emit = () => {
    const now = snapshot();
    const text = JSON.stringify([now, booted, android?.filter(item => item.serial.startsWith('emulator-')) ?? null]);
    if (text === last) return;
    last = text;
    for (const listener of listeners.keys()) listener(now);
  };
  const phones = createIphoneReader({ iphones, simulators, slowMs, settleMs, allowed: () => platform === 'darwin' && wanted().has('ios'), watched: () => listeners.size > 0,
    onRead: (found, running) => { ios = found; booted = running; emit(); }, changed: () => last });
  function start() {
    generation++; last = '';
    const needs = wanted();
    running = [...needs].sort().join(',');
    if (needs.has('android')) {
      const mine = generation;
      const look = () => { void wireless().catch(() => {}).then(() => { if (mine === generation) wirelessTimer = setTimeout(look, wirelessMs); }); };
      look();
    }
    if (needs.has('android')) { adbStreams++; adbWatch = androidWatch({ adb, onList: list => {
      android = list;
      names.follow(list);
      emit();
    } }); }
    if (platform === 'darwin' && needs.has('ios')) {
      muxWatch = usbmuxWatch({ onChange: phones.settle });
      phones.start();
    }
  }
  function stop() {
    generation++;
    adbWatch?.stop(); muxWatch?.stop(); phones.stop(); clearTimeout(wirelessTimer);
    names.clear();
    adbWatch = muxWatch = undefined;
    android = null; ios = null; booted = null; last = ''; running = '';
  }
  return {
    /** The listener gets every change; the first subscriber starts the watching and the last one stops it. @returns {() => void} */
    subscribe(listener, platforms = ['android', 'ios']) {
      const before = wanted();
      listeners.set(listener, new Set(platforms));
      if (listeners.size === 1) start();
      else if (platforms.some(item => !before.has(item))) { stop(); start(); }
      else listener(snapshot());
      return () => {
        if (!listeners.delete(listener)) return;
        if (!listeners.size) stop();
        else if ([...wanted()].sort().join(',') !== running) { stop(); start(); }
      };
    },
    snapshot,
    refresh: () => phones.read(),
    watching: () => listeners.size > 0,
    stats: () => ({ iphoneReads: phones.reads(), adbStreams }),
  };
}
