// @ts-check
import { createHash } from 'node:crypto';
import { chmod, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { MAX_REQUEST_BYTES, MAX_SOCKET_PATH, RECENT_MS } from './agent-socket.constants.mjs';

export const agentChannels = new Set(['agents.profile', 'agents.call', 'session.usage', 'catalog.list', 'code.find', 'screens.known', 'screens.change', 'devices.list', 'devices.models', 'devices.create', 'devices.delete', 'device.openOutside', 'device.closeOutside', 'device.restartDevice', 'device.startOver', 'device.view', 'mirror.phones', 'devices.nearby', 'mirror.control', 'session.plan', 'session.start', 'session.list', 'session.stop', 'session.relink', 'session.verify', 'session.linkable', 'logs.query', 'session.request', 'artifact.screenshot', 'doctor.run', 'session.capture', 'session.record', 'session.evidence', 'device.capabilities', 'device.observe', 'device.act', 'device.flow', 'device.operate', 'device.wait', 'logs.summary', 'devices.boot', 'doctor.install', 'session.options', 'git.branches', 'artifact.reveal', 'session.rerun', 'inspector.dom', 'inspector.storage', 'inspector.performance', 'inspector.sources', 'inspector.store', 'install.check', 'install.run', 'install.list', 'install.cancel', 'install.remove', 'cache.estimate', 'cache.prune', 'session.remove', 'session.share', 'process.stopPortOwner', 'catalog.add', 'catalog.remove', 'contract.read', 'contract.save', 'secrets.status', 'update.check', 'update.prepare', 'update.apply', 'update.status']);

/** @param {string} dataDir */
export function agentSocketPath(dataDir) {
  const hash = createHash('sha256').update(dataDir).digest('hex').slice(0, 12);
  if (process.platform === 'win32') return `\\\\.\\pipe\\mobile-runner-${hash}`;
  const direct = path.join(dataDir, 'agent.sock');
  return direct.length > MAX_SOCKET_PATH ? path.join(os.tmpdir(), `mobile-runner-${hash}.sock`) : direct;
}

/**
 * Local channel for agents: one JSON line per request, one per answer, only allowlisted channels.
 * `handle(channel, payload)` returns the result or throws; `failure(error)` maps a throw to `{ code }`.
 * @param {{ dataDir: string, handle: (channel: string, payload: any) => Promise<any>, failure?: (error: any) => object, channels?: Set<string>, onActivity?: (activity: { active: boolean, sessions: string[] }) => void, recentMs?: number }} options
 */
export async function startAgentSocket({ dataDir, handle, failure = () => ({ code: 'RUNNER_IO_FAILURE' }), channels = agentChannels, onActivity = () => {}, recentMs = RECENT_MS }) {
  const socketPath = agentSocketPath(dataDir);
  const connections = new Set();
  /** @type {Map<string | null, { running: number, at: number }>} `null` is any call; otherwise the session the call named */
  const calls = new Map();
  const live = (/** @type {{ running: number, at: number }} */ entry, /** @type {number} */ now) => entry.running > 0 || now - entry.at < recentMs;
  const snapshot = (/** @type {number} */ now) => ({ active: live(calls.get(null) ?? { running: 0, at: -Infinity }, now), sessions: [...calls].filter(([key, entry]) => key !== null && live(entry, now)).map(([key]) => /** @type {string} */ (key)).sort() });
  let last = JSON.stringify(snapshot(Date.now()));
  /** @type {NodeJS.Timeout | undefined} */
  let expiry;
  /** Tells the window only when use starts or stops, including when the last call's grace period runs out. */
  function publish() {
    clearTimeout(expiry);
    const now = Date.now();
    for (const [key, entry] of calls) if (!live(entry, now)) calls.delete(key);
    const state = snapshot(now);
    const signature = JSON.stringify(state);
    if (signature !== last) { last = signature; try { onActivity(state); } catch { /* telling the window must never stop an answer or leave a call counted as running */ } }
    const next = Math.min(...[...calls.values()].filter(entry => !entry.running).map(entry => entry.at + recentMs - now));
    if (Number.isFinite(next)) expiry = setTimeout(publish, next + 5).unref();
  }
  const touch = (/** @type {(string | null)[]} */ keys, /** @type {number} */ running, /** @type {number | undefined} */ at) => {
    for (const key of keys) { const entry = calls.get(key) ?? { running: 0, at: -Infinity }; calls.set(key, { running: entry.running + running, at: at ?? entry.at }); }
    publish();
  };
  const server = net.createServer(connection => {
    connections.add(connection);
    connection.on('close', () => connections.delete(connection));
    let buffer = '';
    connection.setEncoding('utf8');
    connection.on('error', () => connection.destroy());
    connection.on('data', chunk => {
      buffer += chunk;
      if (buffer.length > MAX_REQUEST_BYTES) { connection.destroy(); return; }
      const lines = buffer.split('\n');
      buffer = /** @type {string} */ (lines.pop());
      for (const line of lines) if (line.trim()) void answer(connection, line);
    });
  });
  /** @param {net.Socket} connection @param {string} line */
  async function answer(connection, line) {
    let request;
    try { request = JSON.parse(line); } catch { request = null; }
    const id = request?.id ?? null;
    // A check the Runner's own helpers make (`quiet`) is not the agent working and never counts as use.
    const keys = request?.quiet === true ? [] : [null, ...(typeof request?.payload?.sessionId === 'string' ? [request.payload.sessionId] : [])];
    touch(keys, 1, undefined);
    let response;
    try {
      if (!channels.has(request?.channel)) throw Object.assign(new Error(), { code: 'COMMAND_INVALID' });
      response = { id, ok: true, result: await handle(request.channel, request.payload ?? {}) };
    } catch (error) { response = { id, ok: false, error: failure(error) }; }
    touch(keys, -1, Date.now());
    if (!connection.destroyed) connection.write(JSON.stringify(response) + '\n');
  }
  if (process.platform !== 'win32') await rm(socketPath, { force: true });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(undefined); }); });
  if (process.platform !== 'win32') await chmod(socketPath, 0o600);
  return {
    path: socketPath,
    // In use means an agent call is running or one finished moments ago; an open connection with no call is not use.
    activity: () => snapshot(Date.now()),
    close: () => new Promise(resolve => { clearTimeout(expiry); server.close(() => resolve(undefined)); for (const connection of connections) connection.destroy(); }),
  };
}
