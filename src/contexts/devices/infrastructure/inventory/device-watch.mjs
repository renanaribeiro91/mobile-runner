// @ts-check
import { watchPhones } from './adb-watch.mjs';
import { createDeviceNames } from './device-names.mjs';
import { watchUsbmux } from './usbmux-watch.mjs';
import { SLOW_BACKOFF_CAP } from './device-watch.constants.mjs';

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
  let adbWatch; let muxWatch; let slowTimer; /** @type {ReturnType<typeof setTimeout> | undefined} */ let wirelessTimer; let slowDelay = slowMs; let settleTimer; let reading = false; let again = false; let generation = 0;
  const stats = { iphoneReads: 0, adbStreams: 0 };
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
  let inflight = Promise.resolve();
  /** One read at a time; asking while one runs waits for it and, if something changed meanwhile, reads once more. A result that arrives after stop() is dropped. */
  function readIphones() {
    if (platform !== 'darwin' || !wanted().has('ios')) return Promise.resolve();
    if (reading) { again = true; return inflight; }
    reading = true;
    const mine = generation;
    inflight = (async () => {
      try { stats.iphoneReads++; const [found, running] = await Promise.all([iphones(), simulators().catch(() => null)]); if (mine === generation) { ios = found; booted = running; emit(); } }
      catch { /* An unreadable devicectl leaves the last known phones. */ }
      finally { if (mine === generation) { reading = false; if (again) { again = false; void readIphones(); } } }
    })();
    return inflight;
  }
  const settle = () => { if (!listeners.size) return; clearTimeout(settleTimer); settleTimer = setTimeout(() => { void readIphones(); }, settleMs); };
  function start() {
    generation++; last = '';
    const needs = wanted();
    running = [...needs].sort().join(',');
    if (needs.has('android')) {
      const mine = generation;
      const look = () => { void wireless().catch(() => {}).then(() => { if (mine === generation) wirelessTimer = setTimeout(look, wirelessMs); }); };
      look();
    }
    if (needs.has('android')) { stats.adbStreams++; adbWatch = androidWatch({ adb, onList: list => {
      android = list;
      names.follow(list);
      emit();
    } }); }
    if (platform === 'darwin' && needs.has('ios')) {
      muxWatch = usbmuxWatch({ onChange: settle });
      void readIphones();
      // Simulators and Xcode devices give no event: they are asked again, less often each time nothing changed (back to `slowMs` once something did).
      slowDelay = slowMs;
      const mine = generation;
      const slow = () => {
        slowTimer = setTimeout(async () => {
          const before = last;
          await readIphones();
          slowDelay = last !== before ? slowMs : Math.min(slowDelay * 2, slowMs * SLOW_BACKOFF_CAP);
          // A stop (and maybe a new start) during the read: this chain is over, the new one belongs to the new generation.
          if (mine === generation) slow();
        }, slowDelay);
      };
      slow();
    }
  }
  function stop() {
    generation++; reading = false; again = false;
    adbWatch?.stop(); muxWatch?.stop(); clearTimeout(slowTimer); clearTimeout(wirelessTimer); clearTimeout(settleTimer);
    names.clear();
    adbWatch = muxWatch = slowTimer = settleTimer = undefined;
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
    refresh: readIphones,
    watching: () => listeners.size > 0,
    stats: () => ({ ...stats }),
  };
}
