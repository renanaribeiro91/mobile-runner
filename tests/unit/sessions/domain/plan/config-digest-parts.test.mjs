import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { changedConfigParts, configDigestParts } from '../../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';

const key = randomBytes(32);
const contract = { id: 'app', version: 1 };
const fields = [{ key: 'API_URL', destination: { kind: 'process-env' } }, { key: 'TOKEN', destination: { kind: 'process-env' } }];
const profile = { steps: [['npm', 'run', 'build']] };
const parts = (values, steps = profile) => configDigestParts(contract, fields, values, steps, key);

test('plano desatualizado diz qual entrada mudou, sem expor valores', () => {
  const before = parts({ API_URL: 'https://a', TOKEN: 'segredo-1' });
  const same = parts({ API_URL: 'https://a', TOKEN: 'segredo-1' });
  assert.deepEqual(changedConfigParts(before, same), []);
  const after = parts({ API_URL: 'https://a', TOKEN: 'segredo-2' }, { steps: [['npm', 'run', 'other']] });
  assert.deepEqual(changedConfigParts(before, after), ['profile', 'value:TOKEN']);
  assert.ok(!JSON.stringify(after).includes('segredo'));
  assert.deepEqual(changedConfigParts(undefined, after), []);
});
