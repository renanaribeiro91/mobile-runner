import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const manifest = {
  schemaVersion: 4, id: 'example.app', repositoryPackageName: 'example-app', kind: 'app',
  displayName: 'Example', adapterId: 'angular-app-web', inspectedSha: 'a'.repeat(40), projectRoot: '.',
  defaultBranch: 'HEAD', nodeVersionSource: { kind: 'engine' }, npmConfig: {}, angularProject: 'app',
  serveTarget: 'serve', buildTarget: 'build', devServer: { port: 4200, servePath: null },
  stages: { dev: { angularConfiguration: null } }, variants: [], platforms: { web: {}, android: null, ios: null },
  configurationContractRef: 'config.json', nativeMaterialization: null,
};
const contract = {
  schemaVersion: 4, repositoryId: manifest.id, status: 'AUDIT_CANDIDATE',
  sourceRef: { ref: 'HEAD', commit: 'a'.repeat(40) }, stageProfiles: ['dev'], fieldDefinitions: [], auditEvidence: ['package.json'],
};

test('schemas atuais validam contrato genérico e rejeitam campos desconhecidos', async () => {
  const ajv = new Ajv({ allErrors: true }); addFormats(ajv);
  const validateManifest = ajv.compile(JSON.parse(await readFile('src/contracts/schemas/repository-manifest.schema.json')));
  const validateConfig = ajv.compile(JSON.parse(await readFile('src/contracts/schemas/configuration-contract.schema.json')));
  assert(validateManifest(manifest), JSON.stringify(validateManifest.errors));
  assert(validateConfig(contract), JSON.stringify(validateConfig.errors));
  assert.equal(contract.repositoryId, manifest.id);
  assert.deepEqual(contract.stageProfiles, Object.keys(manifest.stages));
  assert.equal(validateManifest({ ...manifest, campoRemovido: { kind: 'none' } }), false);
});
