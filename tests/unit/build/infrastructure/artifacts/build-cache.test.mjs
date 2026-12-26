import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { createBuildCache, nativeBuildKey } from '../../../../../src/contexts/build/infrastructure/artifacts/build-cache.mjs';
import { artifactDigest } from '../../../../../src/contexts/build/infrastructure/artifacts/artifact-identity.mjs';

test('o build reaproveitado só vale para o mesmo endereço de Live Reload embutido', async t => {
  const root = await fixture(t);
  const file = path.join(root, 'app.apk');
  await writeFile(file, 'binario');
  const receipt = { file, kind: 'apk', sha256: (await artifactDigest(file, 'apk')).sha256 };
  const cache = createBuildCache(root);
  const key = nativeBuildKey({ inputs: 'a'.repeat(64), liveAddress: 'physical-device:192.168.0.5:14200:' });
  await cache.save(key, receipt, 'token-da-sessao-antiga');
  assert.equal((await cache.find(key, { liveToken: 'token-da-sessao-antiga' }))?.receipt.file, file);
  assert.equal(await cache.find(key, { liveToken: 'token-novo' }), null);
  assert.equal((await cache.find(key))?.liveToken, 'token-da-sessao-antiga');
  await cache.save(key, receipt);
  assert.equal((await cache.find(key, { liveToken: undefined }))?.receipt.file, file);
  assert.equal(await cache.find(key, { liveToken: 'token-novo' }), null);
});

test('o mesmo binário compila uma vez: a segunda sessão espera a primeira e a espera se cancela', async t => {
  const cache = createBuildCache(await fixture(t));
  const order = [];
  let release;
  const first = cache.exclusive('chave', undefined, async () => { order.push('primeira começa'); await new Promise(resolve => { release = resolve; }); order.push('primeira termina'); return 1; });
  await new Promise(resolve => setImmediate(resolve));
  const second = cache.exclusive('chave', undefined, async () => { order.push('segunda começa'); return 2; });
  const controller = new AbortController();
  const cancelled = cache.exclusive('chave', controller.signal, async () => { order.push('cancelada roda'); return 3; });
  controller.abort(new Error('parou'));
  await assert.rejects(cancelled, /parou/);
  assert.deepEqual(order, ['primeira começa']);
  release();
  assert.deepEqual([await first, await second], [1, 2]);
  assert.deepEqual(order, ['primeira começa', 'primeira termina', 'segunda começa']);
  assert.equal(await cache.exclusive('outra', undefined, async () => 'livre'), 'livre');
});

test('compilação anterior do mesmo projeto e plataforma é lembrada; só as mais recentes ficam', async t => {
  const root = await fixture(t);
  const file = path.join(root, 'app.apk');
  await writeFile(file, 'binario');
  const receipt = { file, kind: 'apk', sha256: (await artifactDigest(file, 'apk')).sha256 };
  const cache = createBuildCache(root);
  assert.equal(await cache.hasScope('p|android|dsv|'), false);
  for (const key of ['a', 'b', 'c', 'd']) { await cache.save(key, receipt, undefined, 'p|android|dsv|'); await new Promise(resolve => setTimeout(resolve, 2)); }
  assert.equal(await cache.hasScope('p|android|dsv|'), true);
  assert.equal(await cache.hasScope('p|ios|dsv|'), false);
  assert.equal(await cache.find('a'), null, 'a mais antiga saiu');
  assert.ok(await cache.find('d'));
});

test('a espera por uma compilação não deixa ouvinte de cancelamento preso na sessão depois que termina', async t => {
  const cache = createBuildCache(await fixture(t));
  const { signal } = new AbortController();
  for (let turn = 0; turn < 3; turn++) await cache.exclusive('chave', signal, async () => turn);
  assert.equal(getEventListeners(signal, 'abort').length, 0);
});
