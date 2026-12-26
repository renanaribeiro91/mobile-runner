import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const serverUrl = new URL('../../../src/entrypoints/core/lifecycle/server.mjs', import.meta.url).href;
const BROKEN = 'local.stale-000000000000';

/** The real core on a real data dir, asked through the MCP tools over its agent socket; what it asks the window to approve is collected. */
test('ações do agente no núcleo de verdade: projeto quebrado pode ser tirado, a aprovação mostra os nomes das sessões e compartilhar sessão parada recusa antes de perguntar', async t => {
  if (process.platform === 'win32') return;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-actions-')));
  let core;
  // The core still writes in the folder until it ends.
  t.after(async () => { if (core?.kill()) await once(core, 'close'); await rm(root, { recursive: true, force: true }); });
  const previous = process.env.MR_DATA_DIR;
  process.env.MR_DATA_DIR = root;
  t.after(() => { if (previous === undefined) delete process.env.MR_DATA_DIR; else process.env.MR_DATA_DIR = previous; });
  const { callRunner, handleMessage, waitForRunner } = await import('../../../src/mcp.mjs');
  const { createSession } = await import('../../../src/contexts/sessions/application/store/session-store.mjs');
  await writeFile(path.join(root, 'catalog.json'), JSON.stringify({ schemaVersion: 1, repositories: [{ id: BROKEN, checkoutPath: path.join(root, 'stale'), defaultBranch: 'HEAD', addedAt: '2026-10-30T00:00:00Z' }] }));
  const session = await createSession(root);
  const id = session.state.id;
  await rm(path.join(session.root, 'session.json'), { force: true });
  await writeFile(path.join(session.root, 'state.json'), JSON.stringify({ ...session.state, schemaVersion: 2, state: 'STOPPED', repositoryId: BROKEN, platform: 'android' }));

  const script = `import { EventEmitter } from 'node:events';
    const port = new EventEmitter();
    port.postMessage = message => process.send(message);
    process.parentPort = port;
    process.on('message', data => port.emit('message', { data }));
    await import(${JSON.stringify(serverUrl)});
    process.send({ ready: true });`;
  core = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  const asked = [];
  core.on('message', message => { if (message.event === 'device.confirmation') asked.push(message.payload); });
  await once(core, 'message', { signal: AbortSignal.timeout(15000) });
  await waitForRunner(root, { deadlineMs: 15000 });
  const tool = async (name, args) => {
    const reply = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, (channel, payload) => callRunner(channel, payload, root), '');
    return { text: reply.result.content.map(item => item.text).join('\n'), error: reply.result.isError };
  };

  const removal = await tool('project_remove', { project: BROKEN });
  assert.match(removal.text, /CONFIRMATION_REQUIRED/);
  assert.deepEqual(asked.map(({ id: _id, ...request }) => request), [{ op: 'remove_project', project: BROKEN }]);

  asked.length = 0;
  const records = await tool('session_remove', { sessions: [id] });
  assert.match(records.text, /CONFIRMATION_REQUIRED/);
  assert.deepEqual(asked.map(({ id: _id, ...request }) => request), [{ op: 'remove_sessions', count: 1, sessions: [`${BROKEN} (android)`] }]);

  asked.length = 0;
  const shared = await tool('session_share', { session: id });
  assert.equal(shared.error, true);
  assert.match(shared.text, /SESSION_NOT_LIVE/);
  assert.deepEqual(asked, [], 'sessão que não está viva não vira pedido de aprovação');
});
