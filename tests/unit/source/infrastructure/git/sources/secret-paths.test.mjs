import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { isSecretPath } from '../../../../../../src/contexts/source/infrastructure/git/sources/git-sources.mjs';
import { stageGitSource } from '../../../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs';
import { startLiveSync } from '../../../../../../src/contexts/source/infrastructure/live-sync/live-sync.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

const SECRETS = ['.env', '.env.local', '.env.production', 'app/.env.dsv', 'secrets.json', 'config/secrets.yml', '.npmrc', 'chave.pem', 'a/b/cert.p12', 'release.keystore', 'x.jks'];
const OK = ['src/env.ts', 'environment.ts', 'secretsmanager.ts', 'README.md', 'keystore.md', 'package.json', 'app-values.local.yml'];

test('uma regra só reconhece os caminhos de segredo', () => {
  for (const file of SECRETS) assert.equal(isSecretPath(file), true, file);
  for (const file of OK) assert.equal(isSecretPath(file), false, file);
});

async function repo(t) {
  const root = await fixture(t), source = path.join(root, 'source');
  await mkdir(source, { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=F', '-c', 'user.email=f@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' });
  run('init', '-q', '-b', 'main');
  return { root, source, run };
}

test('o staging de um commit entrega a versão inteira, como o projeto a versionou', async t => {
  const { root, source, run } = await repo(t);
  for (const file of [...SECRETS, ...OK]) { await mkdir(path.dirname(path.join(source, file)), { recursive: true }); await writeFile(path.join(source, file), 'x'); }
  run('add', '-f', '.'); run('commit', '-qm', 'x');
  const destination = path.join(root, 'workspace');
  await stageGitSource({ root: source, sha: run('rev-parse', 'HEAD').trim(), destination });
  const staged = (await readdir(destination, { recursive: true, withFileTypes: true })).filter(item => item.isFile()).map(item => path.relative(destination, path.join(item.parentPath, item.name)));
  for (const file of [...SECRETS, ...OK]) assert.equal(staged.includes(file), true, file);
});

test('o Live Reload não copia segredo editado, como .env.production', async t => {
  const { root, source, run } = await repo(t);
  const session = path.join(root, 'sessions/s1');
  await mkdir(path.join(session, 'workspace'), { recursive: true });
  await writeFile(path.join(source, 'a.ts'), 'um'); run('add', '.'); run('commit', '-qm', 'um');
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspaceDir: 'workspace', excludes: ['.git'], debounceMs: 40 });
  t.after(() => live.stop());
  for (const file of ['.env.production', 'chave.pem', 'a.ts']) await writeFile(path.join(source, file), 'novo');
  await live.reconcile('.env.production').catch(() => {}); await live.reconcile('chave.pem').catch(() => {}); await live.reconcile('a.ts');
  await live.flush();
  assert.equal(await readFile(path.join(session, 'workspace/a.ts'), 'utf8'), 'novo');
  const names = await readdir(path.join(session, 'workspace'));
  assert.equal(names.includes('.env.production') || names.includes('chave.pem'), false);
});
