// @ts-check
import { createHash, randomInt } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { onDevice } from '../adb/adb-address.mjs';
import { REMOTE_JAR, SERVER_CLASS, CONNECT_ATTEMPTS, CONNECT_RETRY_MS, DUMMY_BYTE_MS, OUTPUT_TAIL } from './phone-server.constants.mjs';

/** @typedef {{ socket: import('node:net').Socket, child: import('node:child_process').ChildProcess, port: number }} PhoneServer */

const VENDOR = new URL('../../../../../../vendor/scrcpy/', import.meta.url);

/** The server's arguments after its version: what it is there for (`wanted`), with no audio, screen wake or cleanup helper, reached through a tunnel the host opens. */
export const serverOptions = (/** @type {string} */ scid, /** @type {string[]} */ wanted) => [`scid=${scid}`, 'log_level=error', 'tunnel_forward=true', 'audio=false',
  'cleanup=false', 'power_on=false', 'send_device_meta=false', 'send_dummy_byte=true', ...wanted];

/** The copy of the server on each phone: sending it again costs up to a second on the Wi-Fi. @type {Map<string, Promise<unknown>>} */
const copies = new Map();

/** Sends the server unless the phone already has this very one. @param {(args: string[], timeoutMs?: number) => Promise<string>} exec @param {string} file @param {string} [sha256] */
async function sendServer(exec, file, sha256) {
  if (sha256 && (await exec(['shell', 'sha256sum', REMOTE_JAR], 5000).catch(() => '')).startsWith(sha256)) return;
  await exec(['push', file, REMOTE_JAR], 30000);
}

/** The server's file on the phone, sent once. @param {string} device @param {(args: string[], timeoutMs?: number) => Promise<string>} exec @param {{ file: string, sha256?: string }} server */
function copyOn(device, exec, { file, sha256 }) {
  const copy = copies.get(device) ?? sendServer(exec, file, sha256);
  copies.set(device, copy);
  return copy.catch(error => { copies.delete(device); throw error; });
}

/** The phones made ready since the Runner opened. @type {Set<string>} */
const prepared = new Set();

/** Loads the server on the phone once before the person asks for its screen: the first time costs the phone seconds, the next ones do not. @param {string} device @param {(args: string[], timeoutMs?: number) => Promise<string>} exec */
export async function prepareServer(device, exec, server = vendoredServer) {
  if (prepared.has(device)) return;
  prepared.add(device);
  try {
    const found = await server();
    await copyOn(device, exec, found);
    await exec(['shell', `CLASSPATH=${REMOTE_JAR}`, 'app_process', '/', SERVER_CLASS, found.version, 'cleanup=false', 'list_displays=true'], 20000);
  } catch { prepared.delete(device); }
}

/** Takes the server's file off the phone; one that is running goes on. @param {string} device @param {(args: string[], timeoutMs?: number) => Promise<string>} exec */
export async function removeServer(device, exec) {
  copies.delete(device);
  await exec(['shell', 'rm', '-f', REMOTE_JAR], 5000).catch(() => {});
}

/** The vendored server: its path (the unpacked copy in a packaged app, since adb cannot read an archive) and version, after its SHA-256 matched the pinned one. */
export async function vendoredServer(/** @type {URL} */ directory = VENDOR) {
  const pinned = JSON.parse(await readFile(new URL('scrcpy-server.json', directory), 'utf8'));
  const file = fileURLToPath(new URL(pinned.file, directory)).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
  const sha256 = createHash('sha256').update(await readFile(file)).digest('hex');
  if (sha256 !== pinned.sha256) throw new Error(`o servidor do aparelho embutido não confere com o SHA-256 fixado (${sha256.slice(0, 12)})`);
  return { file, version: /** @type {string} */ (pinned.version), sha256 };
}

/** Waits for the one byte the server writes when it accepts the connection: a forward to a server that is not listening yet closes at once. What comes after it goes to `onData`. */
function connectServer(/** @type {typeof import('node:net').connect} */ connect, /** @type {number} */ port, /** @type {((data: Buffer) => void) | undefined} */ onData) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const timer = setTimeout(() => fail(new Error('o servidor não respondeu')), DUMMY_BYTE_MS);
    const fail = (/** @type {Error} */ error) => { clearTimeout(timer); socket.destroy(); reject(error); };
    socket.once('error', fail);
    socket.once('close', () => fail(new Error('o servidor ainda não escutava')));
    socket.once('data', first => {
      clearTimeout(timer); socket.removeListener('error', fail); socket.removeListener('close', fail);
      socket.setNoDelay(true);
      socket.on('error', () => {});
      if (onData) { if (first.length > 1) onData(first.subarray(1)); socket.on('data', onData); } else socket.resume();
      resolve(socket);
    });
  });
}

/**
 * Puts scrcpy's server on the device and connects to it; `onHeld` receives it once connected and `onGone` when it dies.
 * @param {{ options: string[], onData?: (data: Buffer) => void, adb: () => Promise<string>, exec: (args: string[], timeoutMs?: number) => Promise<string>, device: string, server: () => Promise<{ file: string, version: string, sha256?: string }>,
 *   spawnProcess: typeof import('../../../../../shared/process/execution/child/child.mjs').spawn, connect: typeof import('node:net').connect, newScid?: () => string, sleep: (ms: number) => Promise<unknown>,
 *   closed: () => boolean, onHeld: (held: PhoneServer) => void, onGone: (held: PhoneServer) => void }} deps
 */
export async function startPhoneServer({ options, onData, adb, exec, device, server, spawnProcess, connect, newScid = () => randomInt(2 ** 31).toString(16).padStart(8, '0'), sleep, closed, onHeld, onGone }) {
  const found = await server();
  const scid = newScid();
  await copyOn(device, exec, found);
  const port = Number.parseInt((await exec(['forward', 'tcp:0', `localabstract:scrcpy_${scid}`], 10000)).trim(), 10);
  if (!Number.isInteger(port) || port <= 0) throw new Error('o adb não abriu a porta do servidor do aparelho');
  let output = '';
  let exited = false;
  const child = spawnProcess(await adb(), [...onDevice(device), 'shell', `CLASSPATH=${REMOTE_JAR}`, 'app_process', '/', SERVER_CLASS, found.version, ...serverOptions(scid, options)], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream?.on('data', chunk => { output = (output + chunk).slice(-OUTPUT_TAIL); });
  child.once('exit', () => { exited = true; });
  child.once('error', () => { exited = true; });
  try {
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS && !exited && !closed(); attempt++) {
      try {
        const socket = /** @type {import('node:net').Socket} */ (await connectServer(connect, port, onData));
        // It died while the connection opened: nobody would hear of it.
        if (exited) { socket.destroy(); break; }
        const held = { socket, child, port };
        socket.once('close', () => onGone(held));
        child.once('exit', () => { onGone(held); socket.destroy(); });
        onHeld(held);
        return held;
      } catch { await sleep(CONNECT_RETRY_MS); }
    }
    throw new Error(output.trim() ? `o servidor do aparelho não subiu: ${output.trim()}` : 'o servidor do aparelho não subiu no aparelho a tempo');
  } catch (error) {
    // The file may be gone from the phone: the next start sends it again.
    copies.delete(device);
    child.kill();
    await exec(['forward', '--remove', `tcp:${port}`], 5000).catch(() => {});
    throw error;
  }
}
