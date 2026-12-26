import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { listRepositories } from '../../../../../src/contexts/projects/application/registration/catalog.mjs';
import { discoverNodeVersion } from '../../../../../src/contexts/projects/application/execution/discover-node-version.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { fixture } from '../../../../support/core/helpers.mjs';

async function appFixture(t, name, files = {}, pkg = {}) {
  const root = await fixture(t), checkout = path.join(root, name); await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { stdio: 'ignore' });
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name, scripts: { start: 'ng serve' }, ...pkg }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { demo: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  for (const [file, content] of Object.entries(files)) { await mkdir(path.dirname(path.join(checkout, file)), { recursive: true }); await writeFile(path.join(checkout, file), content); }
  run('add', '.'); run('commit', '-m', 'fixture');
  return { root, checkout };
}
const reader = files => async name => files[name] ?? null;

test('versão do Node vem de cada declarante, na ordem de precedência', async () => {
  const cases = [
    [{ '.tool-versions': 'nodejs 20.11.1\n' }, '20.11.1', '.tool-versions'],
    [{ 'package.json': '{"volta":{"node":"18.19.0"}}' }, '18.19.0', 'package.json (volta.node)'],
    [{ '.gitlab-ci.yml': 'variables:\n  DOCKER_IMAGE_NODE: "cimg/node:18.20.2"\n' }, '18.20.2', '.gitlab-ci.yml'],
    [{ 'bitbucket-pipelines.yml': 'image: node:20-alpine\n' }, '20', 'bitbucket-pipelines.yml'],
    [{ 'Dockerfile': 'FROM node:22.3-slim\n' }, '22.3', 'Dockerfile'],
    [{ '.github/workflows/ci.yml': "- uses: actions/setup-node@v4\n  with:\n    node-version: '24'\n" }, '24', '.github/workflows/ci.yml'],
  ];
  for (const [files, version, source] of cases) {
    assert.deepEqual(await discoverNodeVersion(reader(files), { files: Object.keys(files) }), { version, source });
  }
  const both = { '.tool-versions': 'nodejs 20.1.0', '.gitlab-ci.yml': 'image: node:18' };
  assert.equal((await discoverNodeVersion(reader(both), { files: Object.keys(both) })).version, '20.1.0');
  assert.equal(await discoverNodeVersion(reader({}), {}), null);
});

test('cadastro lê o Node do CI do projeto e guarda no manifesto do Runner, sem escrever no checkout', async t => {
  const { root, checkout } = await appFixture(t, 'ci-app', { '.gitlab-ci.yml': 'variables:\n  DOCKER_IMAGE_NODE: "cimg/node:18.20.2"\n' });
  const entry = await addRepository(checkout, root);
  const manifest = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'projects', entry.id, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.nodeVersionSource, { kind: 'fixed', version: '18.20.2' });
  assert.equal(execFileSync(await resolveBinary('git'), ['-C', checkout, 'status', '--porcelain'], { encoding: 'utf8' }), '');
  assert.equal((await listRepositories(root)).length, 1);
});

test('sem nenhum declarante o cadastro lista onde procurou e aceita a versão informada', async t => {
  const { root, checkout } = await appFixture(t, 'bare-app');
  await assert.rejects(addRepository(checkout, root), error => error.code === 'NODE_VERSION_UNDECLARED' && error.details.searched.includes('.gitlab-ci.yml'));
  await assert.rejects(addRepository(checkout, root, undefined, { nodeVersion: 'latest' }), { code: 'NODE_VERSION_UNDECLARED' });
  const entry = await addRepository(checkout, root, undefined, { nodeVersion: '22' });
  const manifest = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'projects', entry.id, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.nodeVersionSource, { kind: 'fixed', version: '22' });
});
