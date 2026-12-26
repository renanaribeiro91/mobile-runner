import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { resolveConfiguration } from '../../../../../../src/contexts/projects/application/configuration/document/configuration.mjs';

const manifest = { id: 'example.app', stages: { qa: {} }, platforms: { web: {} }, variants: [] };
const field = name => ({ name, sensitivity: 'secret', stages: ['qa'], platforms: ['web'], destination: { kind: 'process-env' }, consumers: ['script.js:1'], status: 'VERIFIED' });
const contract = { schemaVersion: 4, repositoryId: manifest.id, status: 'AUDIT_CANDIDATE', stageProfiles: ['qa'], fieldDefinitions: [field('API_KEY'), field('TOKEN')] };

test('resolve valores declarados e não expõe segredos no status', async t => {
  const root = await fixture(t);
  const secretBridge = { get: async (scope, key) => { assert.equal(scope, 'example.app/qa'); return key === 'TOKEN' ? 'VAULT_SENTINEL' : undefined; } };
  const result = await resolveConfiguration({ manifest, contract, selection: { stage: 'qa', platform: 'web', variant: '' }, secretBridge, env: { MR_SECRET_EXAMPLE_APP_QA_API_KEY: 'ENV_SENTINEL' }, root });
  assert.equal(result.values.API_KEY, 'ENV_SENTINEL');
  assert.equal(result.values.TOKEN, 'VAULT_SENTINEL');
  assert(!JSON.stringify(result.status).includes('SENTINEL'));
});

test('schema aceita somente destino de ambiente genérico', async () => {
  const schema = JSON.parse(await readFile(new URL('../../../../../../src/contracts/schemas/configuration-contract.schema.json', import.meta.url), 'utf8'));
  const validate = new Ajv({ allErrors: true }).compile(schema);
  assert.equal(validate(contract), true, JSON.stringify(validate.errors));
  for (const destination of [{ kind: 'values-yaml', section: 'shared', key: 'API_KEY' }, { kind: 'gradle-properties', key: 'CRED' }, { kind: 'process-env', key: 'ALIAS' }]) {
    assert.equal(validate({ ...contract, fieldDefinitions: [{ ...field('API_KEY'), destination }] }), false);
  }
});
