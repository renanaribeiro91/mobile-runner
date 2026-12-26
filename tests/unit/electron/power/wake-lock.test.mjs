import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeLock } from '../../../../electron/power/wake-lock.mjs';

const recorder = () => { const calls = []; return { calls, start: kind => { calls.push(['start', kind]); return 7; }, stop: id => { calls.push(['stop', id]); } }; };

test('um bloqueio só enquanto alguma sessão trabalha, liberado quando a última termina', () => {
  const blocker = recorder();
  const lock = createWakeLock(blocker);
  lock.note({ id: 'a', state: 'STARTING' });
  lock.note({ id: 'b', state: 'RUNNING' });
  lock.note({ id: 'a', state: 'APP_READY' });
  assert.deepEqual(blocker.calls, [['start', 'prevent-app-suspension']]);
  lock.note({ id: 'a', state: 'STOPPED' });
  assert.equal(blocker.calls.length, 1);
  lock.note({ id: 'b', state: 'FAILED' });
  assert.deepEqual(blocker.calls.at(-1), ['stop', 7]);
});

test('sessões que não trabalham não seguram o Mac acordado e o fim do core libera tudo', () => {
  const blocker = recorder();
  const lock = createWakeLock(blocker);
  lock.note({ id: 'a', state: 'READY' });
  assert.deepEqual(blocker.calls, []);
  lock.note({ id: 'a', state: 'RUNNING' });
  lock.clear();
  assert.deepEqual(blocker.calls, [['start', 'prevent-app-suspension'], ['stop', 7]]);
});

test('espelhar celulares também mantém a tela do computador acesa', () => {
  const blocker = recorder();
  createWakeLock(blocker, 'prevent-display-sleep').note({ id: 'celular', state: 'RUNNING' });
  assert.deepEqual(blocker.calls, [['start', 'prevent-display-sleep']]);
});

test('fechar o Runner não pergunta por sessão que a pessoa já mandou parar, mas o Mac segue acordado até ela parar', () => {
  const blocker = recorder();
  const lock = createWakeLock(blocker);
  lock.note({ id: 'a', state: 'RUNNING' });
  lock.note({ id: 'b', state: 'STARTING' });
  assert.equal(lock.count(), 2);
  lock.note({ id: 'a', state: 'STOPPING' });
  assert.equal(lock.count(), 1);
  lock.note({ id: 'b', state: 'STOPPING' });
  assert.equal(lock.count(), 0);
  assert.equal(blocker.calls.length, 1);
});
