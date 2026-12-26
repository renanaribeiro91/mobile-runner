import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { stageGitSource } from '../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs';

test('snapshot de repositório genérico exclui configuração sensível e preserva contrato', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), destination = path.join(root, 'workspace');
  await mkdir(source);
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init');
  await writeFile(path.join(source, 'angular.json'), JSON.stringify({ projects: { sample: { architect: {
    serve: { options: { extraWebpackConfig: 'federation.js' } },
  } } } }));
  await writeFile(path.join(source, 'federation.js'),
    "withModuleFederationPlugin({ name: 'example', exposes: { './Page': './page.ts' } });");
  for (const file of ['.npmrc', '.env.local', 'secrets.test']) await writeFile(path.join(source, file), 'fixture');
  git('add', '-f', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'fixture');
  const sha = git('rev-parse', 'HEAD');
  await stageGitSource({ root: source, sha, destination });
  assert.deepEqual(JSON.parse(await readFile(path.join(destination, 'angular.json'), 'utf8')).projects.sample.architect.serve.options,
    { extraWebpackConfig: 'federation.js' });
  for (const file of ['.npmrc', '.env.local', 'secrets.test']) await access(path.join(destination, file));
});
