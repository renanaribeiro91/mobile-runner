import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { loadRepositoryManifest, loadConfigurationContract, requiredFields } from '../../../../../src/contexts/projects/infrastructure/contracts/config-contracts.mjs';

test('manifesto de formato antigo ou ausente é recusado como manifesto inválido', async t => {
  const root = await fixture(t);
  await mkdir(path.join(root, 'projects', 'other.legacy'), { recursive: true });
  await writeFile(path.join(root, 'projects', 'other.legacy', 'manifest.json'), JSON.stringify({ id: 'other.legacy', kind: 'host' }));
  await assert.rejects(loadRepositoryManifest('other.legacy', root), { code: 'MANIFEST_INVALID' });
  await assert.rejects(loadConfigurationContract('other.legacy', root), { code: 'MANIFEST_INVALID' });
  await assert.rejects(loadRepositoryManifest('local.unknown', root), { code: 'MANIFEST_INVALID' });
});

test('campos de ambiente vazio são opcionais e preservam o destino', () => {
  const manifest = { id: 'local.example', stages: { dev: {} }, platforms: { web: {} }, variants: [] };
  const contract = { repositoryId: manifest.id, stageProfiles: ['dev'], fieldDefinitions: [
    { name: 'OPTIONAL', stages: [], platforms: ['web'], sensitivity: 'PUBLIC', destination: { kind: 'process-env' } },
  ] };
  assert.deepEqual(requiredFields(contract, { manifest, stage: 'dev', platform: 'web', variant: '' }), [
    { key: 'OPTIONAL', sensitivity: 'PUBLIC', destination: { kind: 'process-env' }, optional: true },
  ]);
  assert.throws(() => requiredFields(contract, { manifest, stage: 'other', platform: 'web' }), { code: 'STAGE_UNSUPPORTED' });
});
