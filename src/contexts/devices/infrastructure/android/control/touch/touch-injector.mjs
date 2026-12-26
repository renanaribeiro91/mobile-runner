// @ts-check
import { randomInt } from 'node:crypto';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { spawn } from '../../../../../../shared/process/execution/child/child.mjs';
import { encodeTouch } from './touch-message.mjs';
import { startTouchServer, vendoredServer } from './touch-server.mjs';
import { REMOTE_JAR } from './touch-injector.constants.mjs';
import { createWorkQueue } from '../../../../../../shared/process/execution/child/work-queue.mjs';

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
  const touches = createWorkQueue();

  const start = () => startTouchServer({ adb, exec, device, server, spawnProcess, connect, newScid, sleep, closed: () => closed,
    onHeld: held => { current = held; }, onGone: held => { if (current === held) current = null; } });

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
      return touches.run(() => send(message));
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
