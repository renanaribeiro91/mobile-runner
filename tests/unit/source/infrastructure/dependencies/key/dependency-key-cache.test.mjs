import test from 'node:test';
import assert from 'node:assert/strict';
import { withDependencyKeyCache } from '../../../../../../src/contexts/source/infrastructure/dependencies/key/dependency-key-cache.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

test('chave de dependências do mesmo commit é calculada uma vez; outra identidade recalcula', async t => {
  const root = await fixture(t);
  let calls = 0;
  const compute = key => async () => { calls++; return { key: key.repeat(64), lockfileAbsent: false }; };
  const identity = { sha: 'a'.repeat(40), runner: 'r1' };
  assert.equal((await withDependencyKeyCache(root, identity, compute('a'))).key, 'a'.repeat(64));
  assert.equal((await withDependencyKeyCache(root, identity, compute('b'))).key, 'a'.repeat(64));
  assert.equal(calls, 1);
  assert.equal((await withDependencyKeyCache(root, { ...identity, runner: 'r2' }, compute('c'))).key, 'c'.repeat(64));
  assert.equal(calls, 2);
});
