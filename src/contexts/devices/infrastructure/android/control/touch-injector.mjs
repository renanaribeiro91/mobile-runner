// @ts-check
import { createHash, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn } from '../../../../../shared/process/execution/child.mjs';
import { onDevice } from '../adb/adb-address.mjs';

const VENDOR = new URL('../../../../../../vendor/scrcpy/', import.meta.url);
const REMOTE_JAR = '/data/local/tmp/mobile-runner-scrcpy.jar';
const SERVER_CLASS = 'com.genymobile.scrcpy.Server';
const CONNECT_ATTEMPTS = 60;
const CONNECT_RETRY_MS = 100;
const DUMMY_BYTE_MS = 1500;
const OUTPUT_TAIL = 300;

// scrcpy v5.0.1: server/.../control/ControlMessage.java (TYPE_INJECT_TOUCH_EVENT = 2) and ControlMessageReader.parseInjectTouchEvent / parsePosition.
const TYPE_INJECT_TOUCH_EVENT = 2;
const ACTION = { down: 0, up: 1, move: 2, cancel: 3 };
// Any id but -1 (the mouse) is a finger for the server.
const FINGER_ID = -2n;
const MESSAGE_BYTES = 32;

/**
 * One touch event in the scrcpy control protocol, big-endian, 32 bytes:
 * type u8 | action u8 | pointerId i64 | x i32 | y i32 | screenWidth u16 | screenHeight u16 | pressure u16 (fixed point, 0xffff = 1.0) | actionButton i32 | buttons i32.
 * The screen size is only compared with the video size, and there is no video here: the server takes x and y as device pixels.
 * @param {'down' | 'move' | 'up' | 'cancel'} phase
 */
export function encodeTouch(phase, /** @type {number} */ x, /** @type {number} */ y) {
  const message = Buffer.alloc(MESSAGE_BYTES);
  message.writeUInt8(TYPE_INJECT_TOUCH_EVENT, 0);
  message.writeUInt8(ACTION[phase], 1);
  message.writeBigInt64BE(FINGER_ID, 2);
  message.writeInt32BE(Math.round(x), 10);
  message.writeInt32BE(Math.round(y), 14);
  message.writeUInt16BE(phase === 'up' || phase === 'cancel' ? 0 : 0xffff, 22);
  return message;
}

/** The server's arguments after its version: touch only (no video, audio, clipboard sync, screen wake or cleanup helper), reached through a tunnel the host opens. */
export const serverOptions = (/** @type {string} */ scid) => [`scid=${scid}`, 'log_level=error', 'tunnel_forward=true', 'video=false', 'audio=false', 'control=true',
  'cleanup=false', 'clipboard_autosync=false', 'power_on=false', 'send_device_meta=false', 'send_dummy_byte=true'];

/** The vendored server: its path (the unpacked copy in a packaged app, since adb cannot read an archive) and version, after its SHA-256 matched the pinned one. */
export async function vendoredServer(/** @type {URL} */ directory = VENDOR) {
  const pinned = JSON.parse(await readFile(new URL('scrcpy-server.json', directory), 'utf8'));
  const file = fileURLToPath(new URL(pinned.file, directory)).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  const sha256 = createHash('sha256').update(await readFile(file)).digest('hex');
  if (sha256 !== pinned.sha256) throw new Error(`o servidor de toque embutido não confere com o SHA-256 fixado (${sha256.slice(0, 12)})`);
  return { file, version: /** @type {string} */ (pinned.version) };
}

/** Waits for the one byte the server writes when it accepts the control connection: a forward to a server that is not listening yet closes at once. */
function connectControl(/** @type {typeof net.connect} */ connect, /** @type {number} */ port) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const timer = setTimeout(() => fail(new Error('o servidor não respondeu')), DUMMY_BYTE_MS);
    const fail = (/** @type {Error} */ error) => { clearTimeout(timer); socket.destroy(); reject(error); };
    socket.once('error', fail);
    socket.once('close', () => fail(new Error('o servidor ainda não escutava')));
    socket.once('data', () => {
      clearTimeout(timer); socket.removeListener('error', fail); socket.removeListener('close', fail);
      socket.setNoDelay(true);
      socket.on('error', () => {});
      socket.resume();
      resolve(socket);
    });
  });
}

/**
 * Live touch for one Android device: scrcpy's server stays running on it (`app_process`, no root) and takes touch events over a socket, so a gesture costs
 * a socket write instead of a `adb shell input` process plus a JVM on the device. It starts on first use (or `warm()`), and one connection serves every gesture.
 * A server that dies is started once more; if that fails too, `touch` rejects with the cause and the caller falls back to `adb shell input`.
 * `exec(args, timeoutMs)` runs adb against this device; `adb()` is the adb binary the server's own `adb shell` process is spawned with.
 * @param {{ adb: () => Promise<string>, exec: (args: string[], timeoutMs?: number) => Promise<string>, device: string, server?: () => Promise<{ file: string, version: string }>,
 *   spawnProcess?: typeof spawn, connect?: typeof net.connect, newScid?: () => string, sleep?: (ms: number) => Promise<unknown> }} deps
 */
export function createTouchInjector({ adb, exec, device, server = vendoredServer, spawnProcess = spawn, connect = net.connect, newScid = () => randomInt(2 ** 31).toString(16).padStart(8, '0'), sleep = delay }) {
  /** @type {{ socket: import('node:net').Socket, child: import('node:child_process').ChildProcess, port: number } | null} */
  let current = null;
  /** @type {Promise<NonNullable<typeof current>> | null} */
  let starting = null;
  let closed = false;
  let queue = Promise.resolve();

  async function start() {
    const { file, version } = await server();
    const scid = newScid();
    await exec(['push', file, REMOTE_JAR], 30000);
    const port = Number.parseInt((await exec(['forward', 'tcp:0', `localabstract:scrcpy_${scid}`], 10000)).trim(), 10);
    if (!Number.isInteger(port) || port <= 0) throw new Error('o adb não abriu a porta do toque');
    let output = '';
    let exited = false;
    const child = spawnProcess(await adb(), [...onDevice(device), 'shell', `CLASSPATH=${REMOTE_JAR}`, 'app_process', '/', SERVER_CLASS, version, ...serverOptions(scid)], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => { output = (output + chunk).slice(-OUTPUT_TAIL); });
    child.once('exit', () => { exited = true; });
    child.once('error', () => { exited = true; });
    try {
      for (let attempt = 0; attempt < CONNECT_ATTEMPTS && !exited && !closed; attempt++) {
        try {
          const socket = /** @type {import('node:net').Socket} */ (await connectControl(connect, port));
          const held = { socket, child, port };
          socket.once('close', () => { if (current === held) current = null; });
          child.once('exit', () => { if (current === held) current = null; socket.destroy(); });
          current = held;
          return held;
        } catch { await sleep(CONNECT_RETRY_MS); }
      }
      throw new Error(output.trim() ? `o servidor de toque não subiu: ${output.trim()}` : 'o servidor de toque não subiu no aparelho a tempo');
    } catch (error) {
      child.kill();
      await exec(['forward', '--remove', `tcp:${port}`], 5000).catch(() => {});
      throw error;
    }
  }

  const ready = () => {
    if (closed) return Promise.reject(new Error('o toque rápido já foi encerrado'));
    if (current && !current.socket.destroyed) return Promise.resolve(current);
    starting ??= start().finally(() => { starting = null; });
    return starting;
  };

  async function release() {
    const held = current;
    current = null;
    if (!held) return;
    held.socket.destroy();
    held.child.kill();
    await exec(['forward', '--remove', `tcp:${held.port}`], 5000).catch(() => {});
  }

  async function write(/** @type {Buffer} */ message) {
    const { socket } = await ready();
    await new Promise((resolve, reject) => socket.write(message, error => error ? reject(error) : resolve(undefined)));
  }

  async function send(/** @type {Buffer} */ message) {
    const connected = Boolean(current);
    try { await write(message); } catch (error) {
      // Only a connection that was working is started again: a server that could not be started has already had its whole wait.
      if (closed || !connected) throw error;
      await release();
      await write(message);
    }
  }

  return {
    /** Starts the server ahead of the first gesture; a failure here is not final (the first gesture tries again). */
    warm: () => ready().then(() => {}, () => {}),
    /** Whether a server is connected now. */
    connected: () => Boolean(current && !current.socket.destroyed),
    /** One touch event; events go to the device in the order they are asked. */
    touch(/** @type {'down' | 'move' | 'up' | 'cancel'} */ phase, /** @type {number} */ x, /** @type {number} */ y) {
      const message = encodeTouch(phase, x, y);
      const run = queue.then(() => send(message), () => send(message));
      queue = run.catch(() => {});
      return run;
    },
    /** Closes the connection, ends the server and takes its file and port back; safe to call twice. */
    async stop() {
      closed = true;
      await starting?.catch(() => {});
      await release();
      await exec(['shell', 'rm', '-f', REMOTE_JAR], 5000).catch(() => {});
    },
  };
}
