import test from 'node:test';
import assert from 'node:assert/strict';
import { createReloadWatch } from '../../src/domain/reload-loop.mjs';

test('recarga em loop é avisada uma vez por crise; uso normal e cargas espaçadas não avisam', () => {
  const watch = createReloadWatch();
  assert.deepEqual([0, 1000, 2000, 3000, 4000].map(at => watch.load(at)), [null, null, null, null, null]);
  assert.equal(watch.load(5000), 6);
  assert.deepEqual([5500, 6000, 9000].map(at => watch.load(at)), [null, null, null]);
  assert.equal(watch.load(30000), null);
  assert.deepEqual([31000, 32000, 33000, 34000].map(at => watch.load(at)), [null, null, null, null]);
  assert.equal(watch.load(35000), 6);
  const calm = createReloadWatch();
  assert.deepEqual([0, 20000, 40000, 60000, 80000, 100000, 120000].map(at => calm.load(at)).filter(Boolean), []);
});
