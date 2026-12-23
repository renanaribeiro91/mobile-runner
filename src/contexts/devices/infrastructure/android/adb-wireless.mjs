// @ts-check
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { freePort } from '../../../../shared/network/free-port.mjs';
import { childRegistry } from '../../../../shared/process/child-registry.mjs';
import { exec as execFile, spawn } from '../../../../shared/process/child.mjs';
import { run } from '../device-command.mjs';
import { wifiWay } from './wifi-way.mjs';

const LISTENER_ENV = { ADB_MDNS_AUTO_CONNECT: '0', ADB_LOCAL_TRANSPORT_MAX_PORT: '5553' };
const ASK_MS = 500;
/** A phone is heard within a second of listening; the last ones of a crowded network take a little more. */
const LOOK_TRIES = 5;
/** Asking more often finds nothing new and only costs the network. */
const AGAIN_MS = 5000;

/** @typedef {{ name: string, address: string }} Heard */
/** The phones `adb mdns services` hears for one service: `name<TAB>_adb-tls-connect._tcp<TAB>address:port`. @param {string} text @param {'pairing' | 'connect'} service @returns {Heard[]} */
export const announcedPhones = (text, service) => text.split('\n').flatMap(line => {
  const [name, kind, address] = line.trim().split(/\s+/);
  return kind?.startsWith(`_adb-tls-${service}.`) && /:\d+$/.test(address ?? '') ? [{ name, address }] : [];
});

/**
 * Listens for the Android phones on the Wi-Fi while `use` runs. adb stops hearing the network when it changes (a VPN, another Wi-Fi) and stays deaf until it restarts, which would drop
 * every phone it holds; so each look has a new listener of its own, which connects to nothing.
 * @template T @param {string} adb @param {(heard: (service: 'pairing' | 'connect') => Promise<Heard[]>) => Promise<T>} use @returns {Promise<T>}
 */
export async function listenWireless(adb, use) {
  const port = await freePort();
  const env = { ...process.env, ...LISTENER_ENV };
  // A child of the Runner, never a daemon: a Runner that closes or dies meanwhile leaves nothing open (`childRegistry`).
  const listener = spawn(adb, ['-P', String(port), '--one-device', 'none', 'server', 'nodaemon'], { env, stdio: 'ignore' });
  let ended = false;
  listener.once('error', () => { ended = true; }); listener.once('exit', () => { ended = true; });
  await childRegistry.remember(listener.pid);
  // Asking before it answers would make adb start a daemon of its own there.
  const heard = async (/** @type {'pairing' | 'connect'} */ service) => ended || !(await answers(port)) ? []
    : announcedPhones((await execFile(adb, ['-P', String(port), 'mdns', 'services'], { timeout: 5000, env }).catch(() => ({ stdout: '' }))).stdout, service);
  try { return await use(heard); }
  finally { listener.kill('SIGKILL'); await childRegistry.forget(listener.pid); }
}

const answers = (/** @type {number} */ port) => new Promise(resolve => {
  const socket = connect({ host: '127.0.0.1', port });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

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
  looking = listen(adb, async heard => {
    const asked = new Set();
    const seen = { asking: false, refused: false };
    for (let tries = 0; tries < LOOK_TRIES; tries++) {
      await wait(ASK_MS);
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
