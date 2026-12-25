// @ts-check
import { adbPhones } from '../android/adb/adb-address.mjs';
import { spawn } from '../../../../shared/process/execution/child.mjs';
import net from 'node:net';
import { parseAdbLine } from '../android/adb/android.mjs';
import { decodeXml, encodeXml } from '../../../../shared/text/plist.mjs';

const USBMUXD = '/var/run/usbmuxd';
/** The slow read of Simulators and Xcode devices waits at most this many times its base interval when nothing changes. */
const SLOW_BACKOFF_CAP = 2;
const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 30000;

/**
 * `adb track-devices` prints the whole list after every change, each as four hex digits of length and then `serial<TAB>state` lines.
 * @param {(devices: { serial: string, state: string }[]) => void} onList
 */
export function createTrackParser(onList) {
  let pending = '';
  return (/** @type {Buffer | string} */ chunk) => {
    pending += chunk.toString();
    for (;;) {
      if (pending.length < 4) return;
      const length = Number.parseInt(pending.slice(0, 4), 16);
      if (!Number.isInteger(length)) { pending = ''; return; }
      if (pending.length < 4 + length) return;
      const body = pending.slice(4, 4 + length);
      pending = pending.slice(4 + length);
      onList(body.split('\n').flatMap(line => parseAdbLine(line) ?? []));
    }
  };
}

const ADB_HOST = '127.0.0.1';
const TRACK_REQUEST = 'host:track-devices';
const TRACK_HELLO = TRACK_REQUEST.length.toString(16).padStart(4, '0') + TRACK_REQUEST;

/**
 * Keeps one `host:track-devices` request open on the adb server and reports each new list; reopens with backoff when it ends.
 * It speaks to the server over its socket, as `adb track-devices` does, so no process is left behind when the Runner ends without stopping it.
 * A server that is not running is started once (`adb start-server`) and asked again.
 * @param {{ adb: () => Promise<string | null>, onList: (devices: { serial: string, state: string }[]) => void, connect?: typeof net.createConnection, spawnImpl?: typeof spawn, timers?: { set: typeof setTimeout, clear: typeof clearTimeout } }} deps
 */
export function watchAdb({ adb, onList, connect = net.createConnection, spawnImpl = spawn, timers = { set: setTimeout, clear: clearTimeout } }) {
  let stopped = false;
  let socket; let timer; let delay = RETRY_MIN_MS;
  const retry = () => { if (!stopped) { timer = timers.set(open, delay); delay = Math.min(delay * 2, RETRY_MAX_MS); } };
  async function open() {
    const file = await adb();
    if (stopped) return;
    if (!file) { onList([]); retry(); return; }
    const port = Number.parseInt(process.env.ANDROID_ADB_SERVER_PORT ?? '', 10) || 5037;
    const parse = createTrackParser(list => { delay = RETRY_MIN_MS; onList(list); });
    let answered = false; let head = '';
    const current = socket = connect({ host: ADB_HOST, port });
    current.once('connect', () => current.write(TRACK_HELLO));
    current.on('data', chunk => {
      if (answered) { parse(chunk); return; }
      head += chunk.toString('latin1');
      if (head.length < 4) return;
      if (!head.startsWith('OKAY')) { current.destroy(); return; }
      answered = true;
      const rest = head.slice(4); head = '';
      if (rest) parse(Buffer.from(rest, 'latin1'));
    });
    current.once('error', error => {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ECONNREFUSED') return;
      const starter = spawnImpl(file, ['start-server'], { shell: false, stdio: 'ignore' });
      starter.once('error', () => {});
    });
    current.once('close', () => { if (socket === current) socket = undefined; onList([]); retry(); });
  }
  void open();
  return { stop() { stopped = true; timers.clear(timer); socket?.destroy(); socket = undefined; } };
}

/** @param {Record<string, unknown>} message */
function muxPacket(message) {
  const body = Buffer.from(encodeXml({ ClientVersionString: 'mobile-runner', ProgName: 'mobile-runner', ...message }));
  const head = Buffer.alloc(16);
  head.writeUInt32LE(16 + body.length, 0); head.writeUInt32LE(1, 4); head.writeUInt32LE(8, 8); head.writeUInt32LE(1, 12);
  return Buffer.concat([head, body]);
}

/**
 * Listens to usbmuxd: it announces each iPhone plugged in or out as it happens, so nothing has to ask the phones.
 * @param {{ onChange: (devices: { id: number, udid: string, connection: string }[]) => void, socketPath?: string, connect?: typeof net.createConnection, timers?: { set: typeof setTimeout, clear: typeof clearTimeout } }} deps
 */
export function watchUsbmux({ onChange, socketPath = USBMUXD, connect = net.createConnection, timers = { set: setTimeout, clear: clearTimeout } }) {
  let stopped = false;
  let socket; let timer; let delay = RETRY_MIN_MS;
  const attached = new Map();
  const retry = () => { if (!stopped) { timer = timers.set(open, delay); delay = Math.min(delay * 2, RETRY_MAX_MS); } };
  function open() {
    attached.clear();
    let pending = Buffer.alloc(0);
    socket = connect(socketPath);
    socket.once('connect', () => { delay = RETRY_MIN_MS; socket?.write(muxPacket({ MessageType: 'Listen' })); onChange([]); });
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 16 && pending.length >= pending.readUInt32LE(0)) {
        const size = pending.readUInt32LE(0);
        /** @type {any} */
        const reply = decodeXml(pending.subarray(16, size).toString('utf8'));
        pending = pending.subarray(size);
        if (reply?.MessageType === 'Attached') attached.set(reply.DeviceID, { id: reply.DeviceID, udid: reply.Properties?.SerialNumber ?? '', connection: reply.Properties?.ConnectionType ?? 'USB' });
        else if (reply?.MessageType === 'Detached') attached.delete(reply.DeviceID);
        else continue;
        onChange([...attached.values()]);
      }
    });
    socket.once('error', () => {});
    socket.once('close', () => { socket = undefined; attached.clear(); onChange([]); retry(); });
  }
  open();
  return { stop() { stopped = true; timers.clear(timer); socket?.destroy(); socket = undefined; } };
}

/** `watchAdb` with each phone once, by its own serial: on the cable and on the Wi-Fi at the same time it is one. @param {Parameters<typeof watchAdb>[0] & { phones?: typeof adbPhones, watch?: typeof watchAdb }} options */
export function watchPhones({ adb, onList, phones = adbPhones, watch = watchAdb, ...options }) {
  let turn = 0;
  const watcher = watch({ ...options, adb, onList: async list => {
    const mine = ++turn;
    const file = await adb();
    const each = file ? await phones(file).catch(() => null) : null;
    if (mine === turn) onList(each?.map(({ id, state }) => ({ serial: id, state })) ?? list);
  } });
  return { ...watcher, stop: () => { turn++; watcher.stop(); } };
}

/**
 * One shared view of the physical phones plugged into or reachable from this computer. It runs only while someone subscribes:
 * adb and usbmuxd announce changes (no polling), and the slower `iphones()` read (devicectl, a spawn) runs on an event, on `refresh()`, or on a long
 * interval for phones that are only on the Wi-Fi and so announce nothing.
 * A phone that turns its Wi-Fi debugging on announces it only on the network: `wireless()` looks for it while someone watches, and adb then tells it is here.
 * Emulators (from the same adb stream) and booted Simulators (`simulators()`, read with the phones) are not part of the view the agents see, but turning one on or off is a change
 * the device pickers must hear, so it makes the listeners hear again with the same view.
 * @param {{ platform?: NodeJS.Platform, adb: () => Promise<string | null>, iphones: () => Promise<any[] | null>, simulators?: () => Promise<string[] | null>, wireless?: () => Promise<void>, wirelessMs?: number, identity: (serial: string) => Promise<{ manufacturer: string | null, model: string | null } | null>,
 *   androidWatch?: typeof watchAdb, usbmuxWatch?: typeof watchUsbmux, slowMs?: number, settleMs?: number, identityRetryMs?: number }} deps
 */
export function createDeviceWatch({ platform = process.platform, adb, iphones, simulators = async () => null, wireless = async () => {}, wirelessMs = 10000, identity, androidWatch = watchPhones, usbmuxWatch = watchUsbmux, slowMs = 30000, settleMs = 400, identityRetryMs = 30000 }) {
  /** The platforms each listener needs: only those are read. @type {Map<(view: { android: any[] | null, ios: any[] | null }) => void, Set<string>>} */
  const listeners = new Map();
  const wanted = () => new Set([...listeners.values()].flatMap(platforms => [...platforms]));
  /** @type {string} */ let running = '';
  /** @type {{ serial: string, state: string }[] | null} */ let android = null;
  /** @type {any[] | null} */ let ios = null;
  /** @type {string[] | null} */ let booted = null;
  const makers = new Map();
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const identityRetries = new Map();
  let adbWatch; let muxWatch; let slowTimer; /** @type {ReturnType<typeof setTimeout> | undefined} */ let wirelessTimer; let slowDelay = slowMs; let settleTimer; let reading = false; let again = false; let generation = 0;
  const stats = { iphoneReads: 0, adbStreams: 0 };
  const snapshot = () => ({
    android: android?.filter(item => !item.serial.startsWith('emulator-')).map(item => ({ ...item, manufacturer: makers.get(item.serial)?.manufacturer ?? null, model: makers.get(item.serial)?.model ?? null })) ?? null,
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
  /** The phone's name is asked once and kept while it stays listed; an answer that fails or says nothing is asked again after a growing wait, never in a tight loop. */
  function readIdentity(/** @type {string} */ serial, /** @type {number} */ attempt) {
    makers.set(serial, null);
    const mine = generation;
    const retry = () => {
      if (mine !== generation || !android?.some(item => item.serial === serial && item.state === 'device')) return;
      identityRetries.set(serial, setTimeout(() => { identityRetries.delete(serial); if (mine === generation) readIdentity(serial, attempt + 1); }, Math.min(identityRetryMs * 2 ** (attempt - 1), Math.max(300000, identityRetryMs))));
    };
    void identity(serial).then(who => { if (mine !== generation) return; if (who) { makers.set(serial, who); emit(); } else retry(); }, () => { if (mine === generation) retry(); });
  }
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
      for (const serial of [...makers.keys()]) if (!list.some(item => item.serial === serial)) { makers.delete(serial); clearTimeout(identityRetries.get(serial)); identityRetries.delete(serial); }
      for (const item of list) if (item.state === 'device' && !item.serial.startsWith('emulator-') && !makers.has(item.serial)) readIdentity(item.serial, 1);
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
    for (const timer of identityRetries.values()) clearTimeout(timer);
    identityRetries.clear();
    adbWatch = muxWatch = slowTimer = settleTimer = undefined;
    android = null; ios = null; booted = null; last = ''; running = ''; makers.clear();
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
