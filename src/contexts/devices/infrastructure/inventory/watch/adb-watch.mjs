// @ts-check
import net from 'node:net';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { adbPhones } from '../../android/adb/adb-address.mjs';
import { parseAdbLine } from '../../android/adb/android.mjs';
import { createRetry } from './watch-retry.mjs';
import { ADB_HOST, TRACK_HELLO } from './device-watch.constants.mjs';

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

/**
 * Keeps one `host:track-devices` request open on the adb server and reports each new list; reopens with backoff when it ends.
 * It speaks to the server over its socket, as `adb track-devices` does, so no process is left behind when the Runner ends without stopping it.
 * A server that is not running is started once (`adb start-server`) and asked again.
 * @param {{ adb: () => Promise<string | null>, onList: (devices: { serial: string, state: string }[]) => void, connect?: typeof net.createConnection, spawnImpl?: typeof spawn, timers?: { set: typeof setTimeout, clear: typeof clearTimeout } }} deps
 */
export function watchAdb({ adb, onList, connect = net.createConnection, spawnImpl = spawn, timers = { set: setTimeout, clear: clearTimeout } }) {
  let socket;
  const { retry, reset, stop: end, stopped } = createRetry(open, timers);
  async function open() {
    const file = await adb().catch(() => null);
    if (stopped()) return;
    if (!file) { onList([]); retry(); return; }
    const port = Number.parseInt(process.env.ANDROID_ADB_SERVER_PORT ?? '', 10) || 5037;
    const parse = createTrackParser(list => { reset(); onList(list); });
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
  return { stop() { end(); socket?.destroy(); socket = undefined; } };
}

/** `watchAdb` with each phone once, by its own serial: on the cable and on the Wi-Fi at the same time it is one. @param {Parameters<typeof watchAdb>[0] & { phones?: typeof adbPhones, watch?: typeof watchAdb }} options */
export function watchPhones({ adb, onList, phones = adbPhones, watch = watchAdb, ...options }) {
  let turn = 0;
  const watcher = watch({ ...options, adb, onList: async list => {
    const mine = ++turn;
    const file = await adb().catch(() => null);
    const each = file ? await phones(file).catch(() => null) : null;
    if (mine === turn) onList(each?.map(({ id, state }) => ({ serial: id, state })) ?? list);
  } });
  return { ...watcher, stop: () => { turn++; watcher.stop(); } };
}
