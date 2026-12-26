// @ts-check
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { onDevice } from '../../adb/adb-address.mjs';
import { REMOTE_JAR, SERVER_CLASS, CONNECT_ATTEMPTS, CONNECT_RETRY_MS, DUMMY_BYTE_MS, OUTPUT_TAIL } from './touch-injector.constants.mjs';

/** @typedef {{ socket: import('node:net').Socket, child: import('node:child_process').ChildProcess, port: number }} TouchServer */

const VENDOR = new URL('../../../../../../../vendor/scrcpy/', import.meta.url);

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
function connectControl(/** @type {typeof import('node:net').connect} */ connect, /** @type {number} */ port) {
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
 * Puts scrcpy's server on the device and connects to it; `onHeld` receives it once connected and `onGone` when it dies.
 * @param {{ adb: () => Promise<string>, exec: (args: string[], timeoutMs?: number) => Promise<string>, device: string, server: () => Promise<{ file: string, version: string }>,
 *   spawnProcess: typeof import('../../../../../../shared/process/execution/child/child.mjs').spawn, connect: typeof import('node:net').connect, newScid: () => string, sleep: (ms: number) => Promise<unknown>,
 *   closed: () => boolean, onHeld: (held: TouchServer) => void, onGone: (held: TouchServer) => void }} deps
 */
export async function startTouchServer({ adb, exec, device, server, spawnProcess, connect, newScid, sleep, closed, onHeld, onGone }) {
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
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS && !exited && !closed(); attempt++) {
      try {
        const socket = /** @type {import('node:net').Socket} */ (await connectControl(connect, port));
        const held = { socket, child, port };
        socket.once('close', () => onGone(held));
        child.once('exit', () => { onGone(held); socket.destroy(); });
        onHeld(held);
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
