import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../../../../../src/entrypoints/core/', import.meta.url));

test('tudo que um serviço do motor pede a outro existe no serviço que o entrega', async t => {
  const { createCore } = await import('../../../../../src/entrypoints/core/lifecycle/create-core.mjs');
  const core = createCore();
  core.window.emit = () => {};
  t.after(() => core.life.shutdown());
  await core.life.lock;
  const missing = [];
  let checked = 0;
  for (const file of (await readdir(folder, { recursive: true })).filter(name => name.endsWith('.mjs'))) {
    const code = await readFile(path.join(folder, file), 'utf8');
    for (const [, service, member] of code.matchAll(/(?<![\w./'-])core\.(\w+)\??\.(\w+)/g)) {
      checked++;
      if (!core[service] || !(member in core[service])) missing.push(`${file}: core.${service}.${member}`);
    }
  }
  assert.ok(checked > 100);
  assert.deepEqual([...new Set(missing)], []);
});

test('parar uma sessão limpa o que era dela e avisa a janela', async t => {
  const { createCore } = await import('../../../../../src/entrypoints/core/lifecycle/create-core.mjs');
  const core = createCore();
  core.window.emit = () => {};
  t.after(() => core.life.shutdown());
  await core.life.lock;
  const told = [];
  core.window.emit = (event, payload) => told.push([event, payload.state]);
  core.control.agentChoice.set('s1', true);
  core.sessions.emitSession({ id: 's1', state: 'STOPPING' });
  assert.deepEqual(told, [['session.changed', 'STOPPING']]);
  assert.equal(core.control.agentChoice.has('s1'), false);
});

test('um passo que falha no encerramento não impede os seguintes: as sessões param assim mesmo', async () => {
  const { createCore } = await import('../../../../../src/entrypoints/core/lifecycle/create-core.mjs');
  const core = createCore();
  core.window.emit = () => {};
  await core.life.lock;
  const done = [];
  const stopAll = core.sessions.coordinator.stopAll;
  core.recordings.evidence.stopAll = async () => { throw new Error('gravação'); };
  core.sessions.coordinator.stopAll = async () => { done.push('sessões'); return stopAll(); };
  core.control.controls.dropAll = async () => { done.push('controles'); };
  await assert.rejects(core.life.shutdown(), /gravação/);
  assert.deepEqual(done, ['sessões', 'controles']);
});
