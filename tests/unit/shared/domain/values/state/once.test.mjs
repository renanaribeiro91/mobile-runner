import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from '../../../../../../src/shared/domain/values/state/once.mjs';

test('o aviso sai uma vez só, mesmo pedido várias vezes, e sem destino não quebra', async () => {
  let told = 0;
  const notice = once(() => { told += 1; });
  await notice(); await notice(); await notice();
  assert.equal(told, 1);
  await once(undefined)();
});
