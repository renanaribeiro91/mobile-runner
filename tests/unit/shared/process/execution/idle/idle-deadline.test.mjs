import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { createIdleDeadline } from '../../../../../../src/shared/process/execution/idle/idle-deadline.mjs';

test('o prazo só vence depois do silêncio inteiro: cada sinal de vida o adia', async () => {
  let fired = 0;
  const deadline = createIdleDeadline(120, () => { fired++; });
  for (let i = 0; i < 5; i++) { await delay(60); deadline.touch(); }
  assert.equal(fired, 0, 'passaram 300 ms no total, mas nunca 120 ms de silêncio');
  await delay(250);
  assert.equal(fired, 1);
});

test('clear() cancela o prazo', async () => {
  let fired = 0;
  const deadline = createIdleDeadline(50, () => { fired++; });
  deadline.clear();
  await delay(150);
  assert.equal(fired, 0);
});

test('o teto total vence mesmo com sinal de vida o tempo todo', async () => {
  let idled = 0, ceiled = 0;
  const deadline = createIdleDeadline(200, () => { idled++; }, { ceilingMs: 250, onCeiling: () => { ceiled++; } });
  for (let i = 0; i < 6; i++) { await delay(60); deadline.touch(); }
  deadline.clear();
  assert.equal(idled, 0);
  assert.equal(ceiled, 1);
});

test('prazos inválidos são recusados em vez de disparar na hora ou nunca', () => {
  for (const bad of [0, -1, 1.5, NaN, undefined, '5']) assert.throws(() => createIdleDeadline(bad, () => {}), { name: 'RangeError' });
  assert.throws(() => createIdleDeadline(100, () => {}, { ceilingMs: 0 }), { name: 'RangeError' });
});
