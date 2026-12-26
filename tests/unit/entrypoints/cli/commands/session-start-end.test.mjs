import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionsCommands } from '../../../../../src/entrypoints/cli/commands/sessions.commands.mjs';

const options = { repo: 'loja', stage: 'dsv', platform: 'android', source: 'branch', ref: 'main', 'plan-digest': 'a'.repeat(64) };
const command = (coordinator, signal) => sessionsCommands['session.start'](options, { signal, coordinator });

test('sessão do terminal: ao parar, fecha também o que o Runner abriu para o aparelho, e o terminal volta', async () => {
  const done = [], controller = new AbortController();
  const session = { id: 's1', state: 'RUNNING' };
  const ended = command({ get: () => session, stopAll: async () => { done.push('stopAll'); },
    start: async () => ({ ...session, stop: async () => { done.push('stop'); session.state = 'STOPPED'; return session; } }) }, controller.signal);
  controller.abort();
  assert.equal((await ended).state, 'STOPPED');
  assert.deepEqual(done, ['stop', 'stopAll']);
});

test('sessão do terminal que falha na partida também fecha tudo e devolve a causa', async () => {
  const done = [];
  await assert.rejects(command({ get: () => null, stopAll: async () => { done.push('stopAll'); }, start: async () => { throw new Error('PARTIDA'); } }), /PARTIDA/);
  assert.deepEqual(done, ['stopAll']);
});
