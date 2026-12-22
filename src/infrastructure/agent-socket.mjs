// @ts-check
import { createHash } from 'node:crypto';
import { chmod, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_SOCKET_PATH = 100;
const RECENT_MS = 30000;
export const agentChannels = new Set(['agents.profile', 'catalog.list', 'devices.list', 'devices.models', 'devices.create', 'devices.delete', 'device.openOutside', 'device.closeOutside', 'device.restartDevice', 'device.startOver', 'device.view', 'session.plan', 'session.start', 'session.list', 'session.stop', 'session.relink', 'session.verify', 'session.linkable', 'logs.query', 'session.request', 'artifact.screenshot', 'doctor.run', 'session.capture', 'session.record', 'session.evidence', 'device.capabilities', 'device.observe', 'device.act', 'device.operate', 'device.wait', 'logs.summary', 'devices.boot', 'doctor.install', 'session.options', 'git.branches', 'artifact.reveal', 'session.rerun', 'inspector.dom', 'inspector.storage', 'inspector.performance', 'inspector.sources', 'inspector.store', 'install.check', 'install.run', 'install.list', 'install.cancel', 'install.remove', 'cache.estimate', 'cache.prune', 'session.remove', 'session.share', 'process.stopPortOwner', 'catalog.add', 'catalog.remove', 'contract.read', 'contract.save', 'secrets.status', 'update.check', 'update.prepare', 'update.apply', 'update.status']);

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
 * @param {{ dataDir: string, handle: (channel: string, payload: any) => Promise<any>, failure?: (error: any) => object, channels?: Set<string> }} options
 */
export async function startAgentSocket({ dataDir, handle, failure = () => ({ code: 'RUNNER_IO_FAILURE' }), channels = agentChannels }) {
  const socketPath = agentSocketPath(dataDir);
  const connections = new Set();
  let lastRequestAt = -Infinity;
  let inFlight = 0;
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
    inFlight += 1;
    let request;
    try { request = JSON.parse(line); } catch { request = null; }
    const id = request?.id ?? null;
    let response;
    try {
      if (!channels.has(request?.channel)) throw Object.assign(new Error(), { code: 'COMMAND_INVALID' });
      response = { id, ok: true, result: await handle(request.channel, request.payload ?? {}) };
    } catch (error) { response = { id, ok: false, error: failure(error) }; }
    inFlight -= 1;
    lastRequestAt = Date.now();
    if (!connection.destroyed) connection.write(JSON.stringify(response) + '\n');
  }
  if (process.platform !== 'win32') await rm(socketPath, { force: true });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(undefined); }); });
  if (process.platform !== 'win32') await chmod(socketPath, 0o600);
  return {
    path: socketPath,
    // In use means a call is running or one finished moments ago; an open connection with no call is not use.
    active: () => inFlight || (Date.now() - lastRequestAt < RECENT_MS ? 1 : 0),
    close: () => new Promise(resolve => { server.close(() => resolve(undefined)); for (const connection of connections) connection.destroy(); }),
  };
}
