import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { addRepository } from '../../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { variablesStatus } from '../../../../../../src/contexts/projects/application/configuration/document/variables-status.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('as variáveis vêm do contrato de agora, mesmo com o projeto cadastrado antes dele', async t => {
  const root = await fixture(t), checkout = path.join(root, 'checkout'), git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { timeout: 20000 });
  await mkdir(checkout);
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.0.0', scripts: { start: 'ng serve', ios: 'x' } }));
  await writeFile(path.join(checkout, '.nvmrc'), '20.11.1');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '-A');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture');
  const { id } = await addRepository(checkout, root);
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { hml: { name: 'Homologação' } }, variants: { loja: { name: 'Loja', environments: { hml: { web: { scripts: ['start'] }, ios: { scripts: ['ios'] } } } } },
    variables: [{ name: 'API_KEY', optional: true }, { name: 'PUSH_KEY', platforms: ['ios'] }] }));
  const secretBridge = { get: async (scope, key) => scope === `${id}/hml` && key === 'API_KEY' ? 'valor' : undefined };
  const seen = async platform => (await variablesStatus({ repositoryId: id, stage: 'hml', platform, variant: 'loja' }, { secretBridge, root })).map(({ key, present }) => [key, present]);
  assert.deepEqual(await seen('ios'), [['API_KEY', true], ['PUSH_KEY', false]]);
  assert.deepEqual(await seen('web'), [['API_KEY', true]]);
});
