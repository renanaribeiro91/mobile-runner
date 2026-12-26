import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { resolveConfiguration, exportEnvText, importEnvFile } from '../../../../../src/contexts/projects/application/configuration/document/configuration.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const field = name => ({ name, sensitivity: 'secret', stages: ['qa'], platforms: ['web'], destination: { kind: 'process-env' }, consumers: ['script.js:1'], status: 'VERIFIED' });

async function setup(t, env) {
  const root = await fixture(t), checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8', timeout: 20000 });
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.0.0', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, '.nvmrc'), '20.11.1');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { qa: { name: 'QA', web: { scripts: ['start'] } } } }));
  await writeFile(path.join(checkout, '.env.local'), env);
  run('add', '-A', '--', '.', ':!.env.local');
  run('-c', 'user.name=F', '-c', 'user.email=f@example.invalid', 'commit', '-qm', 'f');
  const repository = await addRepository(checkout, root);
  const manifest = { id: repository.id, stages: { qa: {} }, platforms: { web: {} }, variants: [] };
  const contract = { schemaVersion: 4, repositoryId: repository.id, status: 'AUDIT_CANDIDATE', stageProfiles: ['qa'], fieldDefinitions: [field('API_KEY'), field('TOKEN'), { ...field('OPCIONAL'), optional: true }] };
  return { root, manifest, contract };
}
const selection = { stage: 'qa', platform: 'web', variant: '' };

test('o valor vem só do Runner: o .env da pasta não preenche nem entra na sessão', async t => {
  const { root, manifest, contract } = await setup(t, 'API_KEY=do-arquivo\nTOKEN="token-do-arquivo"\nFORA=1\n');
  const secretBridge = { get: async (_scope, key) => key === 'API_KEY' ? 'do-cofre' : undefined };
  const { values, status } = await resolveConfiguration({ manifest, contract, selection, secretBridge, env: {}, root });
  assert.deepEqual({ ...values }, { API_KEY: 'do-cofre' });
  assert.deepEqual(status.map(item => [item.key ?? item.name, item.present]), [['API_KEY', true], ['TOKEN', false], ['OPCIONAL', false]]);
});

import { materializeConfig } from '../../../../../src/contexts/sessions/application/run/lifecycle/journal/session-proof.mjs';
import { requiredFields } from '../../../../../src/contexts/projects/infrastructure/contracts/config-contracts.mjs';
import { computeConfigDigest, configDigestParts } from '../../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';
import { getPlanDigestKey } from '../../../../../src/contexts/sessions/infrastructure/plan-digest-key.mjs';

test('os scripts recebem exatamente as variáveis do contrato com valor no Runner, nada do .env da pasta', async t => {
  const { root, manifest, contract } = await setup(t, 'API_KEY=do-arquivo\nTOKEN=token-do-arquivo\nSO_ARQUIVO=1\n');
  const secretBridge = { get: async (_scope, key) => key === 'API_KEY' ? 'do-cofre' : undefined };
  const fields = requiredFields(contract, { ...selection, manifest });
  const runProfile = { command: ['npm', 'run', 'start'] };
  const key = await getPlanDigestKey(root);
  const resolved = await resolveConfiguration({ manifest, contract, selection, secretBridge, env: {}, root });
  const { env, applied } = await materializeConfig({ manifest, intent: selection, root, env: {}, secretBridge, runProfile,
    expectedConfigDigest: computeConfigDigest(contract, fields, resolved.values, runProfile, key),
    expectedConfigParts: configDigestParts(contract, fields, resolved.values, runProfile, key),
    contractLoader: async () => contract, configurationResolver: resolveConfiguration, signal: new AbortController().signal });
  assert.deepEqual({ ...env }, { API_KEY: 'do-cofre' });
  assert.deepEqual(applied, ['API_KEY'], 'só o que o Runner aplicou é citado; o que ficou sem valor não é relatado')
});

import { parseEnvText } from '../../../../../src/contexts/projects/infrastructure/files/project-env-files.mjs';
test('importar um .env escolhido grava as variáveis do contrato, substitui o que estava salvo e aponta o que o arquivo tem fora do contrato', async t => {
  const { root, contract } = await setup(t, '');
  const file = path.join(root, 'time.env');
  await writeFile(file, 'API_KEY=do-arquivo\nTOKEN="token-do-arquivo"\nFORA=1\n');
  const vault = new Map([[`${contract.repositoryId}/qa/API_KEY`, 'do-cofre']]);
  const secretBridge = { get: async (scope, key) => vault.get(`${scope}/${key}`), set: async (scope, key, value) => { vault.set(`${scope}/${key}`, value); } };
  assert.deepEqual(await importEnvFile({ contract, stage: 'qa', secretBridge, file }), { imported: ['API_KEY', 'TOKEN'], undeclared: ['FORA'] });
  assert.equal(vault.get(`${contract.repositoryId}/qa/API_KEY`), 'do-arquivo');
  assert.equal([...vault.keys()].some(key => key.endsWith('/FORA')), false);
  await assert.rejects(importEnvFile({ contract, stage: 'qa', secretBridge, file: root }), { code: 'ENV_FILE_INVALID' });
});

test('exportar gera um .env que, importado, devolve os mesmos valores, inclusive certificado e \\n literal', async t => {
  const { contract } = await setup(t, '');
  const pem = '-----BEGIN KEY-----\nabc\n-----END KEY-----', literal = 'a\\nb';
  const vault = new Map([[`${contract.repositoryId}/qa/API_KEY`, pem], [`${contract.repositoryId}/qa/TOKEN`, literal]]);
  const secretBridge = { get: async (scope, key) => vault.get(`${scope}/${key}`) };
  const { text, count, skipped } = await exportEnvText({ contract, stage: 'qa', secretBridge });
  assert.equal(count, 2); assert.deepEqual(skipped, []);
  assert.deepEqual({ ...parseEnvText(text) }, { API_KEY: pem, TOKEN: literal });
});
