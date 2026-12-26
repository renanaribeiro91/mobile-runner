import test from 'node:test';
import assert from 'node:assert/strict';
import { isStageName, suggestStages } from '../../../../../../src/shared/domain/sessions/pipeline/stage.mjs';

test('ambiente é do projeto: qualquer nome no formato, exceto os reservados', () => {
  for (const name of ['dev', 'dsv', 'staging', 'product', 'qa-2', 'hml']) assert.equal(isStageName(name), true, name);
  for (const name of ['Dev', '2dev', 'android', 'web', '', 'a'.repeat(32), 'dev;x']) assert.equal(isStageName(name), false, name);
});

test('sugestão usa ambientes descobertos em ordem declarada e fallback neutro', () => {
  assert.deepEqual(suggestStages({ flavors: ['dev', 'Product'], angularConfigurations: ['production'] }),
    { dev: { angularConfiguration: null }, product: { angularConfiguration: null }, production: { angularConfiguration: 'production' } });
  assert.deepEqual(suggestStages({ angularConfigurations: ['development', 'staging', 'production'] }), {
    development: { angularConfiguration: 'development' }, staging: { angularConfiguration: 'staging' },
    production: { angularConfiguration: 'production' } });
  assert.deepEqual(suggestStages(), { dev: { angularConfiguration: null } });
  assert.deepEqual(Object.keys(suggestStages({ flavors: ['product', 'staging', 'qa2'] })), ['product', 'staging', 'qa2']);
});
