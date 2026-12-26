import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readdir, } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { materializeConfig } from '../../../../../../../src/contexts/sessions/application/run/lifecycle/journal/session-proof.mjs';
import { requiredFields } from '../../../../../../../src/contexts/projects/infrastructure/contracts/config-contracts.mjs';
import { computeConfigDigest, configDigestParts } from '../../../../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';
import { getPlanDigestKey } from '../../../../../../../src/contexts/sessions/infrastructure/plan-digest-key.mjs';

async function setup(t) {
  const root = await fixture(t), workspace = path.join(root, 'workspace');
  await mkdir(workspace);
  const manifest = { id: 'example.app', stages: { dsv: {} }, platforms: { web: {} }, variants: [] };
  const contract = { schemaVersion: 4, repositoryId: manifest.id, status: 'AUDIT_CANDIDATE', stageProfiles: ['dsv'], fieldDefinitions: [{ name: 'API_KEY', sensitivity: 'secret', stages: ['dsv'], platforms: ['web'], destination: { kind: 'process-env' }, consumers: ['app.js:1'], status: 'VERIFIED' }] };
  const intent = { stage: 'dsv', platform: 'web', variant: '' };
  const fields = requiredFields(contract, { ...intent, manifest });
  const key = await getPlanDigestKey(root);
  const values = { API_KEY: 'APPROVED_SENTINEL' };
  let executed = false;
  return { root, workspace, manifest, intent, fields, contract, key, values,
    options: { root, workspace, manifest, intent, env: {}, node: { nodePath: '/unused/node' },
      signal: new AbortController().signal,
      contractLoader: async () => contract,
      configurationResolver: async () => ({ values, status: fields.map(field => ({ key: field.key, present: true })) }),
      envMaterializer: async () => { executed = true; } },
    executed: () => executed };
}

test('rotação de segredo é recusada antes de executar qualquer gerador', async t => {
  const data = await setup(t);
  const approved = computeConfigDigest(data.contract, data.fields, data.values, undefined, data.key);
  data.values.API_KEY = 'ROTATED_SENTINEL';
  await assert.rejects(materializeConfig({ ...data.options, expectedConfigDigest: approved }), { code: 'PREFLIGHT_STALE' });
  assert.equal(data.executed(), false);
  assert.deepEqual(await readdir(data.workspace), []);
});

test('variáveis vazias do ambiente voltam só pelo nome, para o aviso quando o app não abre', async t => {
  const data = await setup(t);
  data.values = {};
  const runProfile = { command: ['npm', 'run', 'start'] };
  const result = await materializeConfig({ ...data.options, configurationResolver: async () => ({ values: {}, status: [] }), runProfile,
    expectedConfigDigest: computeConfigDigest(data.contract, data.fields, {}, runProfile, data.key, {}),
    expectedConfigParts: configDigestParts(data.contract, data.fields, {}, runProfile, data.key, {}) });
  assert.deepEqual(result.applied, []);
  assert.deepEqual(result.env, {});
});
