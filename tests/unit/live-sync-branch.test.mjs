import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { startLiveSync } from '../../src/contexts/source/infrastructure/live-sync.mjs';
import { inspectGitSource } from '../../src/contexts/source/infrastructure/git-sources.mjs';
import { resolveBinary } from '../../src/shared/process/resolve-binary.mjs';
import { fixture } from '../helpers.mjs';

test('Live Reload segue um commit na mesma branch e para ao trocar de branch na pasta', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  await writeFile(path.join(source, 'a.ts'), 'um');
  run('add', '.'); run('commit', '-qm', 'um');
  const baseline = await inspectGitSource('w', source, {});
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace', excludes: ['.git'], debounceMs: 40, expectedGit: baseline });
  t.after(() => live.stop());
  await writeFile(path.join(source, 'a.ts'), 'dois');
  run('add', '.'); run('commit', '-qm', 'dois');
  await new Promise(resolve => setTimeout(resolve, 300)); await live.flush();
  assert.notEqual(live.state.status, 'SOURCE_BRANCH_CHANGED');
  assert.equal(await readFile(path.join(session, 'workspace/a.ts'), 'utf8'), 'dois');
  run('switch', '-q', '-c', 'outra');
  await writeFile(path.join(source, 'a.ts'), 'tres');
  await new Promise(resolve => setTimeout(resolve, 300)); await live.flush();
  assert.equal(live.state.status, 'SOURCE_BRANCH_CHANGED');
  assert.equal(await readFile(path.join(session, 'workspace/a.ts'), 'utf8'), 'dois');
});

test('dirtyPaths lista o que a pasta tem além do commit, sem os ignorados', async t => {
  const { dirtyPaths } = await import('../../src/contexts/source/infrastructure/git-sources.mjs');
  const root = await fixture(t), source = path.join(root, 'source');
  await mkdir(source, { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  await writeFile(path.join(source, '.gitignore'), '.env.local\n');
  await writeFile(path.join(source, 'a.ts'), 'um'); await writeFile(path.join(source, 'b.ts'), 'b');
  run('add', '.'); run('commit', '-qm', 'um');
  await writeFile(path.join(source, 'a.ts'), 'editado'); await writeFile(path.join(source, 'novo.ts'), 'novo'); await writeFile(path.join(source, '.env.local'), 'SEGREDO=1');
  await rm(path.join(source, 'b.ts'));
  assert.deepEqual((await dirtyPaths(source)).sort(), ['a.ts', 'b.ts', 'novo.ts']);
});
