import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createStoreWatch, storeProgram } from '../../../../../../../src/contexts/toolchain/infrastructure/install/apple/xcode/store-watch.mjs';

const turn = () => new Promise(setImmediate);

test('o andamento da App Store chega só quando muda, uma linha partida não vira número errado e o fim é dito uma vez', async () => {
  const told = [], started = [];
  const watch = createStoreWatch({ platform: 'darwin', tell: percent => told.push(percent), program: async () => '/x/store-progress',
    start: () => { const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stdin: new PassThrough() }); started.push(child); return child; } });
  watch.follow(); watch.follow(); await turn();
  assert.equal(started.length, 1);
  const { stdout } = started[0];
  for (const part of ['1', '7\n17\n1', '8\n']) { stdout.write(part); await turn(); }
  assert.deepEqual(told, [17, 18]);
  watch.follow();
  assert.deepEqual(told, [17, 18, 18]);
  stdout.write('-\n-\n'); await turn();
  assert.deepEqual(told, [17, 18, 18, null]);
  started[0].emit('close'); watch.follow(); await turn();
  assert.equal(started.length, 2);
  assert.equal(told.length, 4);
});

test('fora do Mac, ou sem o programa, simplesmente não há andamento', async () => {
  const fail = () => { throw new Error('não deveria chegar aqui'); };
  createStoreWatch({ platform: 'linux', tell: fail, program: fail }).follow();
  createStoreWatch({ platform: 'darwin', tell: fail, program: async () => { throw new Error('ausente'); } }).follow();
  await turn();
});

test('o programa que vem com o Runner confere com o que foi fixado', async () => { assert.match(await storeProgram(), /store-progress$/); });
