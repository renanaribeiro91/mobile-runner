import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { inspectPackageLayout } from '../../../../../../src/contexts/projects/infrastructure/inspection/packages/package-layout.mjs';

async function repository(t) {
  const root = await fixture(t);
  const checkout = path.join(root, 'repo');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], {
    encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  }).trim();
  run('init', '-q');
  const file = async (name, content) => {
    await mkdir(path.dirname(path.join(checkout, name)), { recursive: true });
    await writeFile(path.join(checkout, name), content);
  };
  const commit = () => {
    run('add', '.');
    run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'snapshot');
    return run('rev-parse', 'HEAD');
  };
  return { root, checkout, file, commit };
}

test('monorepo npm identifica dois projetos/workspaces pelo SHA, sem executar scripts', async t => {
  const repo = await repository(t);
  await repo.file('package.json', JSON.stringify({ name: 'workspace', private: true,
    packageManager: 'npm@10.8.0', workspaces: { packages: ['apps/*'] } }));
  await repo.file('package-lock.json', '{"lockfileVersion":3}');
  await repo.file('apps/web/package.json', JSON.stringify({ name: 'angular-app',
    scripts: { build: `node -e "require('fs').writeFileSync('${path.join(repo.root, 'executed')}', 'unexpected')"` } }));
  await repo.file('apps/web/angular.json', '{"projects":{"web":{"projectType":"application","targets":{"serve":{},"build":{}}}}}');
  await repo.file('apps/mobile/package.json', JSON.stringify({ name: 'fourth-ionic', scripts: { build: 'ionic build' } }));
  await repo.file('apps/mobile/ionic.config.json', '{}');
  await repo.file('tools/package.json', '{"name":"independent-tool"}');
  const sha = repo.commit();
  const report = await inspectPackageLayout({ checkout: repo.checkout, sha });
  assert.equal(report.repoSha, sha);
  assert.ok(report.issues.every(issue => issue.code === 'PACKAGE_MANAGER_UNVERIFIED' && issue.packageRoot === 'tools'));
  assert.deepEqual(report.projects.map(item => item.root), ['.', 'apps/mobile', 'apps/web', 'tools']);
  for (const project of report.projects.slice(1, 3)) {
    assert.equal(project.workspaceRoot, '.');
    assert.equal(project.workspacePattern, 'apps/*');
    assert.equal(project.packageManager, 'npm');
    assert.equal(project.status, 'WORKSPACE');
    assert.deepEqual(project.lockfiles, ['package-lock.json']);
    assert.equal(project.evidence.length, 2);
    assert.ok(project.evidence.every(fact => fact.repoSha === sha && /^[a-f0-9]{64}$/.test(fact.observed)));
    assert.match(project.lockEvidence[0].blobSha, /^[a-f0-9]{40,64}$/);
  }
  assert.equal(report.projects[3].status, 'STANDALONE');
  assert.equal(report.projects[3].workspaceRoot, null);
  assert.equal(report.limits.scriptsExecuted, false);
  await assert.rejects(readFile(path.join(repo.root, 'executed')), { code: 'ENOENT' });
  await repo.file('apps/web/package.json', '{"name":"uncommitted-drift"}');
  const repeated = await inspectPackageLayout({ checkout: repo.checkout, sha });
  assert.deepEqual(repeated, report);
});

test('lockfiles múltiplos e package manager conflitante bloqueiam análise de layout npm', async t => {
  const repo = await repository(t);
  await repo.file('package.json', JSON.stringify({ name: 'root', packageManager: 'npm@10.0.0', workspaces: ['apps/*'] }));
  await repo.file('package-lock.json', '{}');
  await repo.file('apps/one/package.json', JSON.stringify({ name: 'one', packageManager: 'pnpm@9.0.0' }));
  await repo.file('apps/one/pnpm-lock.yaml', 'lockfileVersion: 9.0');
  await repo.file('apps/two/package.json', '{"name":"two"}');
  await repo.file('apps/two/package-lock.json', '{}');
  const report = await inspectPackageLayout({ checkout: repo.checkout, sha: repo.commit() });
  const one = report.projects.find(item => item.root === 'apps/one');
  const two = report.projects.find(item => item.root === 'apps/two');
  assert.deepEqual(one.lockfiles, ['apps/one/pnpm-lock.yaml', 'package-lock.json']);
  assert.deepEqual(one.issues, ['MULTIPLE_LOCKFILES', 'PACKAGE_MANAGER_CONFLICT']);
  assert.equal(one.status, 'NEEDS_REVIEW');
  assert.equal(two.status, 'NEEDS_REVIEW');
  assert.deepEqual(two.lockfiles, ['apps/two/package-lock.json', 'package-lock.json']);
  assert.deepEqual(two.issues, ['MULTIPLE_LOCKFILES']);
});

test('padrão não suportado, traversal e package inválido falham de forma explícita', async t => {
  const repo = await repository(t);
  await repo.file('package.json', JSON.stringify({ name: 'root', workspaces: ['apps/**', '../outside'] }));
  await repo.file('apps/one/package.json', '{"name":"one"}');
  const sha = repo.commit();
  const report = await inspectPackageLayout({ checkout: repo.checkout, sha });
  assert.ok(report.projects.find(item => item.root === '.').issues.includes('WORKSPACE_PATTERN_UNSUPPORTED'));
  assert.ok(report.projects.find(item => item.root === 'apps/one').issues.includes('WORKSPACE_PATTERN_UNSUPPORTED'));
  assert.equal(report.projects.find(item => item.root === 'apps/one').workspaceRoot, null);
  assert.equal(report.projects.find(item => item.root === 'apps/one').status, 'NEEDS_REVIEW');
  await assert.rejects(inspectPackageLayout({ checkout: repo.checkout, sha: '0'.repeat(40) }),
    { code: 'GIT_REFERENCE_UNAVAILABLE' });
  await repo.file('apps/one/package.json', '{not json}');
  const invalidSha = repo.commit();
  await assert.rejects(inspectPackageLayout({ checkout: repo.checkout, sha: invalidSha }),
    { code: 'INSPECTION_INVALID' });
});

test('workspace pnpm vem do pnpm-workspace.yaml e yarn moderno é reconhecido', async t => {
  const repo = await repository(t);
  await repo.file('package.json', JSON.stringify({ name: 'root', private: true, packageManager: 'pnpm@10.34.9' }));
  await repo.file('pnpm-workspace.yaml', "packages:\n  - 'apps/*'\n");
  await repo.file('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  await repo.file('apps/web/package.json', '{"name":"web"}');
  await repo.file('berry/package.json', JSON.stringify({ name: 'berry', packageManager: 'yarn@4.1.0+sha512.abc' }));
  await repo.file('berry/yarn.lock', '__metadata:\n  version: 8\n');
  await repo.file('classic/package.json', '{"name":"classic"}');
  await repo.file('classic/yarn.lock', '# yarn lockfile v1\n');
  const report = await inspectPackageLayout({ checkout: repo.checkout, sha: repo.commit() });
  const web = report.projects.find(item => item.root === 'apps/web');
  assert.equal(web.workspaceRoot, '.');
  assert.equal(web.workspacePattern, 'apps/*');
  assert.equal(web.packageManager, 'pnpm');
  assert.equal(web.packageManagerSpec, 'pnpm@10.34.9');
  assert.equal(web.status, 'WORKSPACE');
  const berry = report.projects.find(item => item.root === 'berry');
  assert.equal(berry.yarnBerry, true);
  assert.equal(berry.packageManagerSpec, 'yarn@4.1.0+sha512.abc');
  const classic = report.projects.find(item => item.root === 'classic');
  assert.equal(classic.packageManager, 'yarn');
  assert.equal(classic.yarnBerry, false);
  assert.equal(classic.packageManagerSpec, null);
});

test('pnpm-workspace.yaml sem packages não faz do projeto um workspace', async t => {
  const repo = await repository(t);
  await repo.file('package.json', JSON.stringify({ name: 'solo', packageManager: 'pnpm@10.34.9' }));
  await repo.file('pnpm-workspace.yaml', 'onlyBuiltDependencies:\n  - esbuild\n');
  await repo.file('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  const report = await inspectPackageLayout({ checkout: repo.checkout, sha: repo.commit() });
  const [solo] = report.projects;
  assert.deepEqual(solo.issues, []);
  assert.equal(solo.status, 'STANDALONE');
  assert.equal(solo.packageManager, 'pnpm');
});
