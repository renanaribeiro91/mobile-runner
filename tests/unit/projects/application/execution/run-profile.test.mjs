import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { resolveRunProfile } from '../../../../../src/contexts/projects/application/execution/run-profile.mjs';
import { projectRegistryConfig, resolveRegistryUrl } from '../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.mjs';
import { FALLBACK_REGISTRY_URL } from '../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.constants.mjs';
import { resolveCommand } from '../../../../../src/contexts/toolchain/infrastructure/environment/login/project-command.mjs';
import { computeConfigDigest } from '../../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';
import { getPlanDigestKey } from '../../../../../src/contexts/sessions/infrastructure/plan-digest-key.mjs';

test('o contrato é a fonte única; sem ele, o padrão detectado', () => {
  const repository = { manifest: { kind: 'app' } };
  const android = { platform: 'android', stage: 'dsv', variant: 'carrinho' };
  const contractAndroid = { steps: [['npm', 'run', 'b:dsv:a']], flavor: 'dsv' };
  assert.deepEqual(resolveRunProfile(repository, android, contractAndroid), contractAndroid);
  assert.deepEqual(resolveRunProfile(repository, android, undefined), {});
  const web = { platform: 'web', stage: 'prod' };
  const contractWeb = { command: ['npm', 'run', 'start'], port: 4200 };
  assert.deepEqual(resolveRunProfile(repository, web, contractWeb, JSON.stringify({ scripts: { start: 'x' } })), contractWeb);
  assert.deepEqual(resolveRunProfile(repository, web, undefined, JSON.stringify({ scripts: { start: 'ng serve' } })), { command: ['npm', 'run', 'start'] });
  assert.equal(resolveRunProfile(repository, web, undefined, JSON.stringify({ scripts: {} })), undefined);
  assert.deepEqual(resolveRunProfile(repository, web, undefined, JSON.stringify({ scripts: { start: 'ng serve' } }), { contract: true }), {});
});

test('o scheme único do Xcode vale quando o contrato não escolhe um', () => {
  const repository = { manifest: { kind: 'app', platforms: { ios: { scheme: 'Gallery' } } } };
  assert.deepEqual(resolveRunProfile(repository, { platform: 'ios', stage: 'dsv' }, { steps: [['npm', 'run', 'b']] }), { steps: [['npm', 'run', 'b']], scheme: 'Gallery' });
  assert.equal(resolveRunProfile(repository, { platform: 'ios', stage: 'dsv' }, { steps: [['npm', 'run', 'b']], scheme: 'App PRD' }).scheme, 'App PRD');
});

test('registry: projeto > Runner > usuário, e credenciais do .npmrc do projeto são ignoradas', () => {
  const project = projectRegistryConfig('registry=https://mirror.example/repo\n@corp:registry=https://mirror.example/corp/\n//mirror.example/:_authToken=LEAK\n');
  assert.deepEqual(project, { registry: 'https://mirror.example/repo/', scopes: { '@corp:registry': 'https://mirror.example/corp/' } });
  assert.equal(resolveRegistryUrl({ npmrc: { registry: 'https://registry.npmjs.org/' }, env: {}, project, configured: FALLBACK_REGISTRY_URL }), 'https://mirror.example/repo/');
  assert.equal(resolveRegistryUrl({ npmrc: { registry: 'https://registry.npmjs.org/' }, env: {}, project: {}, configured: FALLBACK_REGISTRY_URL }), FALLBACK_REGISTRY_URL);
  assert.doesNotMatch(JSON.stringify(project), /LEAK/);
});

test('comando resolve launchers do projeto, programas do PATH e só arquivos dentro do workspace', async t => {
  const work = await fixture(t);
  await mkdir(path.join(work, 'scripts'));
  await writeFile(path.join(work, 'scripts/run.sh'), '#!/bin/sh\n', { mode: 0o755 });
  const options = { work, nodePath: '/n/node', npmCliPath: '/n/lib/npm-cli.js', cliPath: async () => '/w/ng.js' };
  assert.deepEqual(await resolveCommand(['npm', 'start'], options), { file: '/n/node', args: ['/n/lib/npm-cli.js', 'start'] });
  assert.equal((await resolveCommand(['./scripts/run.sh', 'x'], options)).file, path.join(await import('node:fs/promises').then(fs => fs.realpath(work)), 'scripts/run.sh'));
  assert.match((await resolveCommand(['sh', '-c', 'true'], options)).file, /\/sh$/);
  for (const bad of [['../outside.sh'], ['/bin/sh'], ['./missing.sh']]) await assert.rejects(resolveCommand(bad, options), { code: 'COMMAND_INVALID' });
});

test('trocar o comando invalida o digest HMAC; chave persiste privada e valores não são expostos', async t => {
  const root = await fixture(t);
  const key = await getPlanDigestKey(root);
  assert.deepEqual(key, await getPlanDigestKey(root));
  assert.equal((await stat(path.join(root, 'plan-digest-key.v1'))).mode & 0o077, 0);
  const base = computeConfigDigest({}, [], {}, { command: ['npm', 'start'] }, key);
  assert.notEqual(base, computeConfigDigest({}, [], {}, { command: ['npm', 'run', 'x'] }, key));
  assert.notEqual(base, computeConfigDigest({}, [], {}, { command: ['npm', 'start'], steps: [['npm', 'run', 'a']] }, key));
  assert.equal(base, computeConfigDigest({}, [], {}, { command: ['npm', 'start'] }, key));
  assert.notEqual(base, computeConfigDigest({}, [], {}, { command: ['npm', 'start'] }, Buffer.alloc(32, 1)));
  assert.throws(() => computeConfigDigest({}, [], { SECRET: 'known' }), { code: 'CONFIG_INVALID' });
});
