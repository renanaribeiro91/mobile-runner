import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { dirtyPaths } from '../../../../../../src/contexts/source/infrastructure/git/working-copy/git-checkout-state.mjs';

test('dirtyPaths lista editados, novos e removidos sem commit', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dirty-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'a');
  await writeFile(path.join(root, 'a.txt'), '1'); await writeFile(path.join(root, 'b.txt'), '1');
  git('add', '.'); git('commit', '-qm', 'x');
  await writeFile(path.join(root, 'a.txt'), '2'); await writeFile(path.join(root, 'novo.ts'), 'n');
  execFileSync('rm', [path.join(root, 'b.txt')]);
  assert.deepEqual([...(await dirtyPaths(root))].sort(), ['a.txt', 'b.txt', 'novo.ts']);
});

test('dirtyPaths respeita o gitignore global do desenvolvedor', async t => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'home-'));
  await writeFile(path.join(home, '.gitignore_global'), 'build/\n');
  await writeFile(path.join(home, '.gitconfig'), `[core]\n\texcludesFile = ${path.join(home, '.gitignore_global')}\n`);
  const previous = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = previous; });
  const root = await mkdtemp(path.join(os.tmpdir(), 'dirty-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  await mkdir(path.join(root, 'build'));
  await writeFile(path.join(root, 'build', 'saida.o'), 'x'); await writeFile(path.join(root, 'novo.ts'), 'n');
  assert.deepEqual(await dirtyPaths(root), ['novo.ts']);
});
