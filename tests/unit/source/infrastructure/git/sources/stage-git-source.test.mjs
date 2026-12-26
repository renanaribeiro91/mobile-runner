import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { stageGitSource } from '../../../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

const GRADLE_PROPERTIES = 'android.useAndroidX=true\nidwallUrl=https://idwall.example.invalid\nidwallUsername=usuario-literal\nidwallCred=cred-literal\n';

test('extrai o commit selecionado com tudo o que o projeto versiona, sem dependências locais', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'runner-archive-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'repo'); await mkdir(root);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  for (const file of ['a.txt', 'config.local.yml', '.env.local', 'android/gradle.properties', 'sub/secrets.HML', 'android/app.keystore', '.npmrc', 'node_modules/x/index.js']) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), file === 'android/gradle.properties'
      ? GRADLE_PROPERTIES : 'fixture');
  }
  await writeFile(path.join(root, '.gitignore'), 'node_modules/\n');
  run('add', '.'); run('commit', '-m', 'fixture');
  const sha = run('rev-parse', 'HEAD'); const destination = path.join(temp, 'workspace');
  const result = await stageGitSource({ root, sha, destination });
  assert.equal(result.sha, sha); assert.equal(await readFile(path.join(destination, 'a.txt'), 'utf8'), 'fixture');
  for (const file of ['.env.local', 'sub/secrets.HML', 'android/app.keystore', '.npmrc']) assert.equal(await readFile(path.join(destination, file), 'utf8'), 'fixture');
  await assert.rejects(readFile(path.join(destination, 'node_modules/x/index.js')), { code: 'ENOENT' });
  assert.equal(await readFile(path.join(destination, 'config.local.yml'), 'utf8'), 'fixture');
  assert.equal(await readFile(path.join(destination, 'android/gradle.properties'), 'utf8'), GRADLE_PROPERTIES);
  await assert.rejects(stageGitSource({ root, sha: 'HEAD', destination }), { code: 'GIT_REF_INVALID' });
});

test('um tar que falha no meio devolve o erro em vez de derrubar o processo', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'runner-archive-'));
  const previous = process.env.PATH;
  t.after(async () => { process.env.PATH = previous; await rm(temp, { recursive: true, force: true }); });
  const root = path.join(temp, 'repo'), bin = path.join(temp, 'bin'); await mkdir(root); await mkdir(bin);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(root, 'grande.bin'), Buffer.alloc(8 * 1024 * 1024, 1));
  run('add', '.'); run('commit', '-m', 'fixture');
  const sha = run('rev-parse', 'HEAD');
  await writeFile(path.join(bin, 'tar'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  process.env.PATH = `${bin}${path.delimiter}${previous}`;
  await assert.rejects(stageGitSource({ root, sha, destination: path.join(temp, 'workspace') }), { code: 'GIT_ARCHIVE_FAILED' });
});

test('git que termina antes de o tar ser encontrado não deixa a extração esperando para sempre', { skip: process.platform === 'win32', timeout: 20000 }, async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'runner-archive-'));
  const previous = process.env.PATH;
  t.after(async () => { process.env.PATH = previous; await rm(temp, { recursive: true, force: true }); });
  const root = path.join(temp, 'repo'), bin = path.join(temp, 'bin'); await mkdir(root); await mkdir(bin);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args]).toString().trim();
  run('init', '-q'); await writeFile(path.join(root, 'a.txt'), 'fixture'); run('add', '.'); run('commit', '-qm', 'fixture');
  const sha = run('rev-parse', 'HEAD');
  await writeFile(path.join(bin, 'git'), `#!/bin/sh\nexec "${git}" "$@"\n`, { mode: 0o755 });
  // The folders in between make the search for tar outlast the whole git archive.
  process.env.PATH = [bin, ...Array.from({ length: 12000 }, (_, index) => `/x${index}`), previous].join(path.delimiter);
  const destination = path.join(temp, 'workspace');
  await stageGitSource({ root, sha, destination });
  assert.equal(await readFile(path.join(destination, 'a.txt'), 'utf8'), 'fixture');
});

test('link com espaço em volta do destino não engana a conferência, e no Windows o motivo é o do Windows', { skip: process.platform === 'win32' }, async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'runner-archive-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'repo'), destination = path.join(temp, 'workspace'); await mkdir(path.join(root, 'a/b/d'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args]).toString().trim();
  run('init', '-q'); await writeFile(path.join(root, 'c'), 'fixture');
  await symlink('../../../c', path.join(root, 'a/b/d/ ..'));
  run('add', '.'); run('commit', '-qm', 'dentro');
  await assert.rejects(stageGitSource({ root, sha: run('rev-parse', 'HEAD'), destination, platform: 'win32' }), { code: 'GIT_LINKS_ON_WINDOWS' });
  await symlink(' ../../../outside', path.join(root, 'a/b/d/evil'));
  run('add', '.'); run('commit', '-qm', 'fora');
  await assert.rejects(stageGitSource({ root, sha: run('rev-parse', 'HEAD'), destination }), { code: 'GIT_ARCHIVE_UNSAFE' });
  await assert.rejects(access(destination));
});
