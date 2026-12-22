import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises';
import net from 'node:net';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { agentSocketPath, startAgentSocket } from '../../src/infrastructure/agent-socket.mjs';

const exchange = (socketPath, send) => new Promise((resolve, reject) => {
  const connection = net.createConnection(socketPath);
  let received = '';
  connection.setEncoding('utf8');
  connection.on('connect', () => connection.write(send));
  connection.on('data', chunk => { received += chunk; if (received.includes('\n')) { connection.destroy(); resolve(received.trim()); } });
  connection.on('close', () => resolve(received.trim()));
  connection.on('error', reject);
});

test('socket real: 0600, allowlist e resposta por linha', async () => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-sock-')));
  const socket = await startAgentSocket({ dataDir: root, handle: async (channel, payload) => ({ channel, payload }), failure: error => ({ code: error.code ?? 'RUNNER_IO_FAILURE' }) });
  try {
    assert.equal(socket.path, path.join(root, 'agent.sock'));
    assert.equal((await stat(socket.path)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await exchange(socket.path, JSON.stringify({ id: 7, channel: 'catalog.list', payload: { a: 1 } }) + '\n')), { id: 7, ok: true, result: { channel: 'catalog.list', payload: { a: 1 } } });
    assert.deepEqual(JSON.parse(await exchange(socket.path, JSON.stringify({ id: 8, channel: 'core.shutdown', payload: {} }) + '\n')), { id: 8, ok: false, error: { code: 'COMMAND_INVALID' } });
    assert.deepEqual(JSON.parse(await exchange(socket.path, 'não é json\n')), { id: null, ok: false, error: { code: 'COMMAND_INVALID' } });
  } finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});

test('socket órfão é removido e caminho longo usa o fallback em tmpdir', async () => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-sock-')));
  const long = path.join(root, 'x'.repeat(100));
  assert.notEqual(path.dirname(agentSocketPath(long)), long);
  assert.equal(path.dirname(agentSocketPath(long)), os.tmpdir());
  const handle = async () => ({ ok: true });
  const first = await startAgentSocket({ dataDir: long, handle });
  const second = await startAgentSocket({ dataDir: long, handle });
  try {
    assert.equal(second.path, first.path);
    assert.equal((await stat(second.path)).mode & 0o777, 0o600);
    assert.equal(JSON.parse(await exchange(second.path, JSON.stringify({ id: 1, channel: 'catalog.list' }) + '\n')).ok, true);
  } finally { await first.close(); await second.close(); await rm(root, { recursive: true, force: true }); }
});

test('pedido maior que 1 MiB fecha a conexão', async () => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-sock-')));
  const socket = await startAgentSocket({ dataDir: root, handle: async () => ({}) });
  try {
    assert.equal(await exchange(socket.path, 'x'.repeat(1024 * 1024 + 10)), '');
  } finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});

test('active conta chamada em andamento ou recente; conexão aberta sem uso não conta', async () => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-sock-')));
  const socket = await startAgentSocket({ dataDir: root, handle: async () => ({}) });
  try {
    assert.equal(socket.active(), 0);
    const first = net.createConnection(socket.path);
    const second = net.createConnection(socket.path);
    await Promise.all([once(first, 'connect'), once(second, 'connect')]);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(socket.active(), 0);
    first.destroy(); second.destroy();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(socket.active(), 0);
    await exchange(socket.path, JSON.stringify({ id: 1, channel: 'catalog.list' }) + '\n');
    assert.equal(socket.active(), 1);
  } finally { await socket.close(); await rm(root, { recursive: true, force: true }); }
});
