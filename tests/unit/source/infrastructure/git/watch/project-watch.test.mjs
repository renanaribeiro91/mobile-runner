import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createProjectWatch, gitFolders } from '../../../../../../src/contexts/source/infrastructure/git/watch/project-watch.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore' });
const until = async (check, ms = 3000) => { for (const end = Date.now() + ms; Date.now() < end; await delay(25)) if (check()) return true; return check(); };

async function repository(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'project-watch-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  await writeFile(path.join(root, 'README.md'), 'x\n');
  git(root, 'add', '.'); git(root, 'commit', '-qm', 'first');
  return root;
}

test('checkout, commit e o arquivo do projeto avisam a tela, uma vez por rajada, e remover para de avisar', async t => {
  const root = await repository(t);
  const calls = [];
  const watch = createProjectWatch({ notify: id => calls.push(id), debounceMs: 50 });
  t.after(() => watch.remove('p'));
  await watch.add('p', root, '.mobile-runner.json');
  assert.equal(watch.has('p'), true);

  git(root, 'checkout', '-qb', 'develop');
  assert.ok(await until(() => calls.length === 1), 'checkout avisa');
  await delay(150);
  assert.equal(calls.length, 1, 'uma rajada é um aviso só');

  await writeFile(path.join(root, '.mobile-runner.json'), '{}\n');
  assert.ok(await until(() => calls.length === 2), 'o arquivo do projeto avisa');

  git(root, 'add', '.'); git(root, 'commit', '-qm', 'second');
  assert.ok(await until(() => calls.length === 3), 'commit avisa');

  await writeFile(path.join(root, 'README.md'), 'y\n');
  await delay(200);
  assert.equal(calls.length, 3, 'outro arquivo da pasta não avisa');

  watch.remove('p');
  assert.equal(watch.has('p'), false);
  git(root, 'checkout', '-q', 'main');
  await delay(200);
  assert.equal(calls.length, 3);
});

test('worktree ligada: a pasta do git dela e a comum, onde ficam as branches', async t => {
  const root = await repository(t);
  const linked = path.join(root, '..', `${path.basename(root)}-wt`);
  t.after(() => rm(linked, { recursive: true, force: true }));
  git(root, 'worktree', 'add', '-q', linked, '-b', 'feature');
  const folders = await gitFolders(linked);
  assert.equal(folders.commonDir, path.join(root, '.git'));
  assert.equal(path.dirname(folders.gitDir), path.join(root, '.git', 'worktrees'));
  assert.deepEqual(await gitFolders(root), { gitDir: path.join(root, '.git'), commonDir: path.join(root, '.git') });
});
