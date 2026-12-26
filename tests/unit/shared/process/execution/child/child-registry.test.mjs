import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createChildRegistry } from '../../../../../../src/shared/process/execution/child/child-registry.mjs';

const fresh = async (identities, ended, signalled = []) => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'mr-children-')), 'runtime', 'children.json');
  return createChildRegistry({ file, identity: async pid => identities.get(pid) ?? null, terminate: async pid => { ended.push(pid); }, signal: pid => { signalled.push(pid); } });
};

test('o que o Runner iniciou e ficou para trás é encerrado no próximo início; o que terminou normal ou virou outro programa não é tocado', async () => {
  const identities = new Map([[100, 'a'], [200, 'b'], [300, 'c']]), ended = [];
  const registry = await fresh(identities, ended);
  for (const pid of [100, 200, 300]) await registry.remember(pid);
  await registry.forget(200);
  identities.set(300, 'outro'); // pid reaproveitado por outro programa
  assert.equal(await registry.reap(), 2);
  assert.deepEqual(ended, [100]);
  assert.equal(await registry.reap(), 0);
});

test('lembrar de um processo que já não existe não grava nada', async () => {
  const ended = [], registry = await fresh(new Map(), ended);
  await registry.remember(999);
  assert.equal(await registry.reap(), 0);
  assert.deepEqual(ended, []);
});

test('um processo que não lidera grupo (daemon do Gradle) sobrevive ao sinal de grupo e é encerrado pelo próprio pid; um que saiu não é sinalizado', async () => {
  const identities = new Map([[100, 'a'], [200, 'b']]), ended = [], signalled = [];
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'mr-children-')), 'runtime', 'children.json');
  const registry = createChildRegistry({ file, identity: async pid => identities.get(pid) ?? null,
    terminate: async pid => { ended.push(pid); if (pid === 200) identities.delete(pid); }, signal: pid => { signalled.push(pid); } });
  await registry.remember(100); await registry.remember(200);
  await registry.reap();
  assert.deepEqual(ended, [100, 200]);
  assert.deepEqual(signalled, [100]);
});

test('o que outro Runner vivo iniciou na mesma pasta de dados não é encerrado; quando ele sai, o próximo início encerra', async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'mr-children-')), 'runtime', 'children.json');
  const identities = new Map([[100, 'a'], [200, 'b'], [1, 'app'], [2, 'terminal']]), ended = [];
  const runner = owner => createChildRegistry({ file, owner, identity: async pid => identities.get(pid) ?? null, terminate: async pid => { ended.push(pid); }, signal: () => {} });
  const app = runner(1), terminal = runner(2);
  await app.remember(100); await terminal.remember(200);
  await app.reap();
  assert.deepEqual(ended, [100]);
  identities.delete(2);
  await app.reap();
  assert.deepEqual(ended, [100, 200]);
});

test('dois Runners gravando ao mesmo tempo na mesma pasta de dados não perdem o registro um do outro', async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'mr-children-')), 'runtime', 'children.json');
  const pids = Array.from({ length: 20 }, (_, index) => 100 + index), ended = [];
  const identities = new Map([[1, 'app'], [2, 'terminal'], ...pids.map(pid => [pid, 'vivo'])]);
  const runner = owner => createChildRegistry({ file, owner, identity: async pid => identities.get(pid) ?? null, terminate: async pid => { ended.push(pid); identities.delete(pid); }, signal: () => {} });
  const app = runner(1), terminal = runner(2);
  await Promise.all(pids.map((pid, index) => (index % 2 ? app : terminal).remember(pid)));
  identities.delete(1); identities.delete(2);
  await runner(3).reap();
  assert.deepEqual(ended.sort(), pids);
});
