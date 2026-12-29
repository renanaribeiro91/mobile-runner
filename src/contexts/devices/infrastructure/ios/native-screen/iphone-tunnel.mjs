// @ts-check
import os from 'node:os';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { sourceFor, tunnelAddressOf } from '../../connection/network/device-network.mjs';
import { devicectl, xcrun } from '../device/devicectl/devicectl.mjs';
import { HOLD_S, MOST_PORTS, NETSTAT, RENEW_MS, REMOTECTL } from './iphone-tunnel.constants.mjs';

/** The ports of the phone this Mac is connected to inside the tunnel, the newest first: one of them is its list of services. @param {string} connections `netstat -anlW`: without `l` macOS cuts the end of the address @param {string} phone */
export function phonePorts(connections, phone) {
  const ports = connections.split('\n').map(line => line.trim().split(/\s+/)).filter(item => item[5] === 'ESTABLISHED' && item[4]?.startsWith(`${phone}.`)).map(item => Number(item[4].slice(phone.length + 1)));
  return [...new Set(ports)].filter(port => port > 0).sort((a, b) => b - a).slice(0, MOST_PORTS);
}

/** The identity this Mac gives itself to every phone. @param {string} dump `remotectl dumpstate` */
export const macIdentity = dump => /UUID: ([0-9A-F-]{36})/i.exec(dump)?.[1];

/**
 * The tunnel macOS keeps to an iPhone, over the cable or the Wi-Fi alike: asking devicectl for anything opens it. Answers how a program of this computer reaches the phone in it.
 * @param {string} id CoreDevice's name for the phone @param {{ ctl?: typeof devicectl, exec?: typeof run, interfaces?: typeof os.networkInterfaces, inside?: boolean }} [deps] @returns {Promise<string[]>}
 */
export async function openTunnel(id, { ctl = devicectl, exec = run, interfaces = os.networkInterfaces, inside = false } = {}) {
  const renewed = ctl(['device', 'info', 'lockState', '--device', id], 15000, { inside }), told = exec(REMOTECTL, ['dumpstate'], 5000);
  renewed.catch(() => {}); told.catch(() => {});
  const look = async () => { const { devices = [] } = await ctl(['list', 'devices']); return tunnelAddressOf(devices.find((/** @type {any} */ device) => device.identifier === id)); };
  // A tunnel that is already open is used at once: the command above only keeps it so.
  let phone = await look();
  if (!phone) { await renewed; phone = await look(); }
  const mac = phone && sourceFor(phone, null, interfaces()), identity = macIdentity(String(await told));
  const ports = phone ? phonePorts(String(await exec(NETSTAT, ['-anlW', '-p', 'tcp'], 5000)), phone) : [];
  if (!phone || !mac || !identity || !ports.length) throw new RunnerError('DEVICE_UNREACHABLE');
  return [phone, mac, identity, ports.join(',')];
}

/** Keeps the tunnel open while `work` runs, touching nothing on the phone. @template T @param {string} id @param {() => Promise<T>} work @param {{ ctl?: typeof devicectl }} [deps] @returns {Promise<T>} */
export async function keepingTunnel(id, work, { ctl = devicectl } = {}) {
  const timer = setInterval(() => void ctl(['device', 'info', 'lockState', '--device', id], 15000, { inside: true }).catch(() => {}), RENEW_MS);
  try { return await work(); } finally { clearInterval(timer); }
}

/** Keeps the tunnel open for as long as the screen is shown, with one command that only listens. macOS puts its own developer image on a phone that has none when it starts, so it starts after the picture came. @param {string} id @param {typeof spawn} [start] */
export function holdTunnel(id, start = spawn) {
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  let over = false;
  const listen = async () => {
    if (over) return;
    child = start(await xcrun(), ['devicectl', 'device', 'notification', 'observe', '--device', id, '--name', 'dev.mobilerunner.hold', '--timeout', String(HOLD_S)], { shell: false, stdio: 'ignore' });
    if (over) { child.kill(); return; }
    child.once('error', () => {});
    child.once('exit', () => { if (!over) setTimeout(() => void listen().catch(() => {}), RENEW_MS / 4).unref(); });
  };
  void listen().catch(() => {});
  return () => { over = true; child?.kill(); };
}
