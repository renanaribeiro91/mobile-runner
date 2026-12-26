import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const cli = new URL('../../../src/cli.mjs', import.meta.url).pathname;
const serverUrl = new URL('../../../src/entrypoints/core/lifecycle/server.mjs', import.meta.url).href;

test('logs persistidos têm a mesma leitura sanitizada via CLI e IPC do Core', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-log-parity-')));
  let core;
  // The core still writes in the folder until it ends.
  t.after(async () => { if (core?.kill()) await once(core, 'close'); await rm(root, { recursive: true, force: true }); });
  const previous = process.env.MR_DATA_DIR;
  process.env.MR_DATA_DIR = root;
  t.after(() => { if (previous === undefined) delete process.env.MR_DATA_DIR; else process.env.MR_DATA_DIR = previous; });
  const { createSession } = await import('../../../src/contexts/sessions/application/store/session-store.mjs');
  const { createLogStore } = await import('../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs');
  const session = await createSession(root);
  const id = session.state.id;
  await rm(path.join(session.root, 'session.json'));
  await writeFile(path.join(session.root, 'state.json'), JSON.stringify({
    ...session.state, schemaVersion: 2, state: 'STOPPED',
  }));
  const store = createLogStore({ sessionRoot: session.root, sessionId: id });
  const ts = new Date().toISOString();
  await store.append({ channel: 'build', severity: 'error', ts, code: 'BUILD_FAILED', message: 'Angular build failed: token=PRIVATE_LOG_CANARY' });
  await store.append({ channel: 'http', severity: 'info', ts, code: 'HTTP_OBSERVED', message: 'https://secret.invalid/?token=PRIVATE_LOG_CANARY' });
  await store.close();

  const env = { ...process.env, MR_DATA_DIR: root };
  const cliResult = await run(process.execPath, [cli, 'logs', '--session', id, '--json'], { env, timeout: 15000 });
  const cliEvents = JSON.parse(cliResult.stdout).events;
  assert.equal(cliEvents.length, 2);
  assert.equal(cliEvents[0].code, 'BUILD_FAILED');
  assert.match(cliEvents[0].message, /Angular build failed/);
  assert.equal(cliEvents[1].message, 'HTTP HTTP_OBSERVED');
  assert(!JSON.stringify(cliEvents).includes('PRIVATE_LOG_CANARY'));
  assert(!await readFile(path.join(session.root, 'events.jsonl'), 'utf8').then(text => text.includes('PRIVATE_LOG_CANARY')));

  const script = `import { EventEmitter } from 'node:events';
    const port = new EventEmitter();
    port.postMessage = message => process.send(message);
    process.parentPort = port;
    process.on('message', data => port.emit('message', { data }));
    await import(${JSON.stringify(serverUrl)});
    process.send({ ready: true });`;
  core = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const [ready] = await once(core, 'message', { signal: AbortSignal.timeout(15000) });
  assert.equal(ready.ready, true);
  const response = once(core, 'message', { signal: AbortSignal.timeout(15000) });
  core.send({ id: 1, channel: 'logs.query', payload: { sessionId: id, limit: 1000 } });
  const [reply] = await response;
  assert.equal(reply.ok, true, JSON.stringify(reply.error));
  assert.deepEqual(reply.result, cliEvents);
  assert(!JSON.stringify(reply.result).includes('PRIVATE_LOG_CANARY'));
});
