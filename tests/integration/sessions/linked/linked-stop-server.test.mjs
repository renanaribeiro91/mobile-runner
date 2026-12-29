import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const replyTo = (port, id) => new Promise(resolve => {
  const receive = message => { if (message.id === id && (message.ok !== undefined || message.error !== undefined)) { port.off('response', receive); resolve(message); } };
  port.on('response', receive);
});

test('session.stop leva junto só o provedor pedido, e recusa o que outro app vivo ainda usa', async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-linked-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  process.env.MR_DATA_DIR = root;
  const port = new EventEmitter();
  port.postMessage = message => port.emit('response', message);
  process.parentPort = port;
  const ready = once(port, 'response');
  const { startControl } = await import('../../../../src/contexts/observation/infrastructure/logs/console/control.mjs');
  await import('../../../../src/entrypoints/core/lifecycle/server.mjs');
  assert.equal((await ready)[0].event, 'core.ready');
  let next = 1;
  const call = (channel, payload) => { const id = next++; const reply = replyTo(port, id); port.emit('message', { data: { id, channel, payload } }); return reply; };

  // Whatever fails below, the core is closed: left open it would hold the whole run.
  let closed = false;
  t.after(async () => { if (!closed) await call('core.shutdown', {}); });

  // A live session owned by "someone else": the control endpoint answers stop and records STOPPED, like a real owner would.
  const sessions = new Map();
  const write = async (entry, patch) => {
    entry.state = { ...entry.state, ...patch, sequence: entry.state.sequence + 1 };
    await mkdir(path.join(entry.root, 'receipts'), { recursive: true, mode: 0o700 });
    await writeFile(path.join(entry.root, 'receipts', `state-${String(entry.state.sequence).padStart(8, '0')}.json`), JSON.stringify(entry.state), { mode: 0o600 });
    await writeFile(path.join(entry.root, 'state.tmp'), JSON.stringify(entry.state), { mode: 0o600 });
    await rename(path.join(entry.root, 'state.tmp'), path.join(entry.root, 'state.json'));
  };
  const live = async (id, extra = {}) => {
    const entry = { root: path.join(root, 'sessions', id), state: { schemaVersion: 3, owner: 'mobile-runner', id, state: 'RUNNING', sequence: 0, createdAt: new Date().toISOString(), repositoryId: 'app', ...extra } };
    await mkdir(entry.root, { recursive: true, mode: 0o700 });
    await write(entry, {});
    const control = await startControl(entry, () => write(entry, { state: 'STOPPED' }));
    t.after(() => control.stop());
    sessions.set(id, entry);
    return entry;
  };
  const provider = '11111111-1111-4111-8111-111111111111', first = '22222222-2222-4222-8222-222222222222', second = '33333333-3333-4333-8333-333333333333';
  const link = { repositoryId: 'carrinho', sessionId: provider, startedHere: true };
  await live(provider, { repositoryId: 'carrinho' });
  await live(first, { links: [link] });
  await live(second, { links: [{ ...link, startedHere: false }] });
  const stateOf = async id => JSON.parse(await readFile(path.join(root, 'sessions', id, 'state.json'), 'utf8')).state;
  // The owner answers the request first and stops right after.
  const stopped = async id => { const deadline = Date.now() + 10000; while (Date.now() < deadline && (await stateOf(id)) !== 'STOPPED') await new Promise(resolve => setTimeout(resolve, 50)); return stateOf(id); };

  const refused = await call('session.stop', { sessionId: first, alsoStop: [provider] });
  assert.equal(refused.error.code, 'LINKED_PROVIDER_IN_USE');
  assert.deepEqual([await stateOf(first), await stateOf(provider)], ['RUNNING', 'RUNNING']);
  assert.equal((await call('session.stop', { sessionId: first, alsoStop: [second] })).error.code, 'ARGUMENT_INVALID');

  const listed = (await call('session.list', {})).result;
  assert.deepEqual(listed.find(session => session.id === provider).usedBy.map(user => user.id).sort(), [first, second].sort());
  assert.equal(listed.find(session => session.id === first).links[0].state, 'RUNNING');

  // Without alsoStop the provider stays; once the other app is gone, stopping along takes the provider down.
  assert.equal((await call('session.stop', { sessionId: second })).error, undefined);
  assert.deepEqual([await stopped(second), await stateOf(provider)], ['STOPPED', 'RUNNING']);
  assert.equal((await call('session.stop', { sessionId: first, alsoStop: [provider] })).error, undefined);
  assert.deepEqual([await stopped(first), await stopped(provider)], ['STOPPED', 'STOPPED']);
  closed = true;
  assert.equal((await call('core.shutdown', {})).result.stopped, true);
});
