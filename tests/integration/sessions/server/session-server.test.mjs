import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const replyTo = (port, id) => waitForMessage(port, message => message.id === id && (message.ok !== undefined || message.error !== undefined));
const waitForMessage = (port, matches) => new Promise(resolve => {
  const receive = message => { if (matches(message)) { port.off('response', receive); resolve(message); } };
  port.on('response', receive);
});

test('core informa falha de início assíncrona', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-server-')));
  let second;
  // The core still writes in the folder until it ends.
  t.after(async () => { if (second?.kill()) await once(second, 'close'); await rm(root, { recursive: true, force: true }); });
  process.env.MR_DATA_DIR = root;
  const checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { stdio: 'ignore' });
  git('init'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fixture-app', scripts: { start: 'ng serve' }, engines: { node: '>=22' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } }, prod: { web: { scripts: ['start'] } } } }));
  git('add', '.'); git('commit', '-m', 'fixture');
  const { addRepository } = await import('../../../../src/contexts/projects/application/registration/register-project.mjs');
  const repository = await addRepository(checkout, root);
  const port = new EventEmitter();
  port.postMessage = message => port.emit('response', message);
  process.parentPort = port;
  const ready = once(port, 'response');
  await import('../../../../src/entrypoints/core/lifecycle/server.mjs');
  assert.equal((await ready)[0].event, 'core.ready');
  const intent = { repositoryId: repository.id, stage: 'prod', platform: 'web', variant: '', sourceMode: 'local' };
  // The core also sends secret-bridge requests on this port, so replies are matched by id, never by arrival order.
  const call = (id, channel, payload) => { const reply = replyTo(port, id); port.emit('message', { data: { id, channel, payload } }); return reply; };
  let response;
  const cli = new URL('../../../../src/cli.mjs', import.meta.url).pathname;
  const runCli = promisify(execFile);
  await assert.rejects(runCli(process.execPath, [cli, 'repos', 'add', '--path', root], { env: { ...process.env, MR_DATA_DIR: root } }), error => {
    assert.equal(JSON.parse(error.stdout).code, 'RUNNER_BUSY');
    return true;
  });
  const read = await runCli(process.execPath, [cli, 'repos', 'list'], { env: { ...process.env, MR_DATA_DIR: root } });
  assert.deepEqual(JSON.parse(read.stdout).repositories.map(repo => repo.id), [repository.id]);
  const serverUrl = new URL('../../../../src/entrypoints/core/lifecycle/server.mjs', import.meta.url).href;
  const script = `import { EventEmitter } from 'node:events';
    const port = new EventEmitter(); port.postMessage = value => { if (value.id !== undefined) process.send(value); };
    process.parentPort = port;
    process.on('message', data => port.emit('message', { data }));
    await import(${JSON.stringify(serverUrl)}); process.send({ ready: true });`;
  second = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  await once(second, 'message');
  let reply = once(second, 'message');
  second.send({ id: 1, channel: 'settings.get', payload: {} });
  assert.equal((await reply)[0].ok, true);
  reply = once(second, 'message');
  second.send({ id: 2, channel: 'settings.set', payload: { corporateCaFile: '/tmp/ca.pem' } });
  assert.equal((await reply)[0].error.code, 'RUNNER_BUSY');
  reply = once(second, 'message');
  second.send({ id: 3, channel: 'secrets.set', payload: { scope: 'registry/default', key: 'TOKEN', value: 'SENTINEL' } });
  assert.equal((await reply)[0].error.code, 'RUNNER_BUSY');
  const announced = waitForMessage(port, message => message.event === 'session.changed' && message.payload.state === 'STARTING');
  response = call(2, 'session.start', { intent, planDigest: 'a'.repeat(64) });
  const accepted = await response;
  assert.equal(accepted.result.state, 'STARTING');
  // Accepted means visible: announced at once and listed before its first state reaches disk.
  assert.equal((await announced).payload.id, accepted.result.id);
  const listed = (await call(20, 'session.list', {})).result.find(session => session.id === accepted.result.id);
  assert.deepEqual([listed?.state, listed?.repositoryId, listed?.platform, listed?.sourceMode], ['STARTING', repository.id, 'web', 'local']);
  // The event is matched by what it says, not by arrival order: other core messages may interleave.
  const event = await waitForMessage(port, message => message.event === 'session.changed' && message.payload.id === accepted.result.id && message.payload.state !== 'STARTING');
  assert.equal(event.event, 'session.changed');
  assert.equal(event.payload.id, accepted.result.id);
  assert.equal(event.payload.state, 'FAILED');
  // Which code names the failure depends on this machine (toolchain, busy ports, disk); it is always the stopped plan item's own code.
  assert.match(event.payload.reason, /^[A-Z][A-Z0-9_]+$/);
  // A start refused before anything reached disk stays listed with its reason, so an agent polling the list sees why.
  const refused = (await call(21, 'session.list', {})).result.find(session => session.id === accepted.result.id);
  assert.deepEqual([refused?.state, refused?.reason, refused?.repositoryId], ['FAILED', event.payload.reason, repository.id]);
  // Its logs are empty, never SESSION_NOT_FOUND: the screen opens the logs of an accepted session at once.
  assert.deepEqual((await call(22, 'logs.query', { sessionId: accepted.result.id, limit: 100 })).result, []);

  response = call(3, 'session.start', { intent, planDigest: 'a'.repeat(64) });
  const cancelled = (await response).result;
  const messages = [];
  let finish;
  const finished = new Promise(resolve => { finish = resolve; });
  const receive = message => {
    messages.push(message);
    if (message.event === 'session.changed' && message.payload.state === 'STOPPED') finish();
  };
  port.on('response', receive);
  void call(4, 'session.stop', { sessionId: cancelled.id });
  await finished;
  port.off('response', receive);
  assert.equal(messages.find(message => message.id === 4)?.result.state, 'STOPPING');
  assert.equal(messages.find(message => message.event === 'session.changed' && message.payload.state === 'STOPPED')?.payload.id, cancelled.id);

  // A branch accepted is a branch from the first listing, before any state exists: the list never calls it "Desenvolver".
  const branchIntent = { ...intent, sourceMode: 'ref', ref: 'main' };
  // Two identical starts in the same instant open one session: the second answers with the first.
  const [one, two] = (await Promise.all([call(30, 'session.start', { intent: branchIntent, planDigest: 'a'.repeat(64) }), call(31, 'session.start', { intent: branchIntent, planDigest: 'a'.repeat(64) })])).map(item => item.result);
  assert.equal(one.id, two.id);
  assert.equal([one, two].filter(item => item.existing === true).length, 1, 'um abriu a sessão, o outro recebeu a mesma');
  const accepted2 = (await call(32, 'session.list', {})).result.find(session => session.id === one.id);
  assert.deepEqual([accepted2?.sourceMode, accepted2?.ref], ['ref', 'main']);
  assert.equal((await call(33, 'session.list', {})).result.filter(session => session.sourceMode === 'ref').length, 1);
  // The list the screens read carries the app version a session recorded: no mock in between.
  const { createSession } = await import('../../../../src/contexts/sessions/application/store/session-store.mjs');
  const recorded = await createSession(root);
  await writeFile(path.join(recorded.root, 'session.json'), JSON.stringify({ ...recorded.state, state: 'STOPPED', repositoryId: repository.id, stage: 'prod', platform: 'web', appVersion: '3.4.5' }));
  assert.equal((await call(36, 'session.list', {})).result.find(session => session.id === recorded.state.id)?.appVersion, '3.4.5');

  // "Rodar de novo" repeats the stored choices through a fresh plan.
  const rerunState = async (id, intent) => {
    const dir = path.join(root, 'sessions', id);
    await mkdir(path.join(dir, 'receipts'), { recursive: true, mode: 0o700 });
    const state = JSON.stringify({ schemaVersion: 3, owner: 'mobile-runner', id, state: 'STOPPED', sequence: 1, createdAt: new Date().toISOString(), intent });
    await writeFile(path.join(dir, 'state.json'), state, { mode: 0o600 });
    await writeFile(path.join(dir, 'receipts', 'state-00000001.json'), state, { mode: 0o600 });
  };
  const dsv = '11111111-1111-4111-8111-111111111111';
  await rerunState(dsv, { ...intent, stage: 'dsv' });
  response = call(5, 'session.rerun', { sessionId: dsv });
  const blocked = await response;
  assert.ok(blocked.result, JSON.stringify(blocked));
  // Whether the fresh plan is READY depends on this machine's toolchain; the rerun starts exactly when it is.
  if (blocked.result.started === null) assert.notEqual(blocked.result.status, 'READY');
  else assert.equal(blocked.result.started.state, 'STARTING');
  assert.equal((await call(7, 'core.shutdown', {})).result.stopped, true);
});
