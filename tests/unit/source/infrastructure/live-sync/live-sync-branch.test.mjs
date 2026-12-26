import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, readFile, rm, utimes } from 'node:fs/promises';
import path from 'node:path';
import { createBranchGuard } from '../../../../../src/contexts/source/infrastructure/git/working-copy/branch-guard.mjs';
import { startLiveSync } from '../../../../../src/contexts/source/infrastructure/live-sync/live-sync.mjs';
import { inspectGitSource } from '../../../../../src/contexts/source/infrastructure/git/sources/git-sources.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { fixture } from '../../../../support/core/helpers.mjs';

test('Live Reload segue um commit na mesma branch e para ao trocar de branch na pasta', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  await writeFile(path.join(source, 'a.ts'), 'um');
  run('add', '.'); run('commit', '-qm', 'um');
  const baseline = await inspectGitSource('w', source, {});
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspaceDir: 'workspace', excludes: ['.git'], debounceMs: 40, expectedGit: baseline });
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

async function onMain(t, options) {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  await writeFile(path.join(source, 'a.ts'), 'um'); await writeFile(path.join(source, 'b.ts'), 'b');
  run('add', '.'); run('commit', '-qm', 'um');
  for (const name of ['a.ts', 'b.ts']) await writeFile(path.join(session, 'workspace', name), await readFile(path.join(source, name)));
  const issues = [];
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspaceDir: 'workspace', excludes: ['.git'], debounceMs: 40,
    expectedGit: await inspectGitSource('w', source, {}), onIssue: async event => { issues.push(event.eventCode); }, ...options(run, source) });
  t.after(() => live.stop());
  return { source, live, issues, run, copied: name => readFile(path.join(session, 'workspace', name), 'utf8') };
}

test('a branch trocada enquanto o arquivo é aplicado não entra na sessão', async t => {
  let switched = false;
  const { source, live, issues, copied } = await onMain(t, (run, folder) => ({ guardFor: async options => {
    const guard = await createBranchGuard(options);
    return { ...guard, untouched: async () => {
      if (!switched) {
        switched = true;
        run('switch', '-q', '-c', 'outra');
        await writeFile(path.join(folder, 'a.ts'), 'tres');
      }
      return guard.untouched();
    } };
  } }));
  await writeFile(path.join(source, 'a.ts'), 'dois');
  await live.reconcile('a.ts');
  assert.equal(switched, true);
  assert.equal(await copied('a.ts'), 'um');
  assert.equal(live.state.status, 'SOURCE_BRANCH_CHANGED');
  assert.deepEqual(issues, ['LIVE_SOURCE_BRANCH_CHANGED']);
});

test('com o Git no meio de uma troca, espera ela terminar; o arquivo que a outra branch não tem continua na sessão', async t => {
  const { source, live, issues, run, copied } = await onMain(t, () => ({}));
  const lock = path.join(source, '.git/index.lock');
  await writeFile(lock, '');
  await writeFile(path.join(source, 'a.ts'), 'tres'); await rm(path.join(source, 'b.ts'));
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.deepEqual([await copied('a.ts'), await copied('b.ts')], ['um', 'b']);
  await rm(lock); run('switch', '-q', '-c', 'outra');
  await live.flush();
  assert.deepEqual([await copied('a.ts'), await copied('b.ts')], ['um', 'b']);
  assert.deepEqual(issues, ['LIVE_SOURCE_BRANCH_CHANGED']);
});

test('uma trava velha, de um Git que morreu, não segura o Live Reload, e parar não espera o Git', async t => {
  const { source, live, copied } = await onMain(t, () => ({}));
  const lock = path.join(source, '.git/index.lock'), old = new Date(Date.now() - 120000);
  await writeFile(lock, ''); await utimes(lock, old, old);
  await writeFile(path.join(source, 'a.ts'), 'dois');
  await live.reconcile('a.ts');
  assert.equal(await copied('a.ts'), 'dois');
  await writeFile(lock, '');
  const applying = live.reconcile('b.ts');
  await live.stop(); await applying;
  assert.equal(live.state.status, 'STOPPED');
});

test('dirtyPaths lista o que a pasta tem além do commit, sem os ignorados', async t => {
  const { dirtyPaths } = await import('../../../../../src/contexts/source/infrastructure/git/working-copy/git-checkout-state.mjs');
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

test('parar com a pasta do projeto apagada encerra o Live Reload: nada continua observando nem copiando', async t => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', ...args], { stdio: 'ignore' });
  run('init', '-q', '-b', 'main'); await writeFile(path.join(source, 'a.ts'), 'um'); run('add', '.'); run('commit', '-qm', 'um');
  const issues = [];
  const live = await startLiveSync({ sourceRoot: source, sessionRoot: session, workspaceDir: 'workspace', excludes: ['.git'], debounceMs: 40, expectedGit: await inspectGitSource('w', source, {}), onIssue: event => issues.push(event) });
  await rm(source, { recursive: true, force: true });
  await live.stop();
  assert.equal(live.state.status, 'STOPPED');
  await assert.rejects(live.reconcile('a.ts'), { code: 'LIVE_WATCH_STOPPED' });
});
