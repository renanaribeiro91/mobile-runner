import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { wait } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/connection/wait.mjs';

test('cada espera que termina não fica presa ao sinal da sessão, e um sinal já parado não espera', async () => {
  const stopped = new AbortController();
  for (let turn = 0; turn < 20; turn++) await wait(1, stopped.signal);
  assert.equal(getEventListeners(stopped.signal, 'abort').length, 0);
  stopped.abort();
  const started = performance.now();
  await wait(5000, stopped.signal);
  assert.ok(performance.now() - started < 1000);
});
