import assert from 'node:assert/strict';
import test from 'node:test';
import { createSteadyList } from '../../../../ui/src/features/mirror/phones/model/steady-list.ts';

const phone = { id: 'a', ready: true }, here = { phones: [phone], saved: [] }, gone = { phones: [], saved: [{ id: 'a' }] };
const ids = shown => [shown.found.phones.map(item => item.id).join(), shown.found.saved.map(item => item.id).join()];
function list() { const clock = { at: 0 }; return { clock, steady: createSteadyList(() => clock.at) }; }

test('quem sai espera um momento no lugar, vai para Salvos e não volta nas leituras seguintes', () => {
  const { clock, steady } = list();
  steady.take(steady.begin(), here, 1500);
  const first = steady.take(steady.begin(), gone, 1500);
  assert.deepEqual([ids(first), first.leaving], [['a', ''], true]);
  clock.at = 1600;
  for (let i = 0; i < 5; i++) { assert.deepEqual(ids(steady.take(steady.begin(), gone, 1500)), ['', 'a']); clock.at += 500; }
  assert.deepEqual(ids(steady.take(steady.begin(), here, 1500)), ['a', '']);
});

test('a leitura que começou antes e termina depois não muda nada', () => {
  const { steady } = list();
  steady.take(steady.begin(), here, 0);
  const old = steady.begin(), recent = steady.begin();
  assert.deepEqual(ids(steady.take(recent, gone, 0)), ['', 'a']);
  assert.equal(steady.take(old, here, 0), null);
});

test('depois de sair da página, uma leitura de antes não aparece na volta', () => {
  const { steady } = list();
  const old = steady.begin();
  steady.forget();
  assert.equal(steady.take(old, here, 0), null);
  assert.deepEqual(ids(steady.take(steady.begin(), gone, 1500)), ['', 'a']);
});
