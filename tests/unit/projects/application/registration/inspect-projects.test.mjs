import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../../support/core/helpers.mjs';
import { resolveBinary } from '../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { inspectProjects } from '../../../../../src/contexts/projects/application/registration/inspect-projects.mjs';
import { inspectCodemagic } from '../../../../../src/contexts/projects/infrastructure/inspection/ci/codemagic.mjs';
import { setRepositoryStages } from '../../../../../src/contexts/projects/application/configuration/document/project-stages.mjs';
import { addRepository } from '../../../../../src/contexts/projects/application/registration/register-project.mjs';
import { nativePlatforms } from '../../../../../src/contexts/projects/domain/run/native-platforms.mjs';
import { listRepositories, removeRepository } from '../../../../../src/contexts/projects/application/registration/catalog.mjs';
import { loadRepositoryManifest } from '../../../../../src/contexts/projects/infrastructure/contracts/config-contracts.mjs';
import { planSession } from '../../../../../src/contexts/sessions/application/start/plan-session.mjs';
import { createSessionCoordinator } from '../../../../../src/contexts/sessions/application/start/start-session.mjs';
import { FALLBACK_REGISTRY_URL } from '../../../../../src/contexts/source/infrastructure/dependencies/registry/registry.constants.mjs';

const diskStat = async () => ({ bavail: 20 * 1024 ** 3, bsize: 1 });

test('inspector encontra dois apps Angular no SHA sem executar scripts ou ler node_modules', async t => {
  const root = await fixture(t), checkout = path.join(root, 'source');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fixture-workspace',
    scripts: { start: 'node server.mjs', build: `node -e "require('fs').writeFileSync('${path.join(root, 'executed')}', 'bad')"` } }));
  await writeFile(path.join(checkout, '.nvmrc'), `${process.versions.node}\n`);
  await writeFile(path.join(checkout, 'package-lock.json'), '{"lockfileVersion":3}');
  await writeFile(path.join(checkout, 'server.mjs'), 'process.stdout.write("fixture only")');
  await writeFile(path.join(checkout, 'capacitor.config.json'), '{}');
  await mkdir(path.join(checkout, 'ios-backup', 'App.xcodeproj'), { recursive: true });
  await writeFile(path.join(checkout, 'ios-backup', 'App.xcodeproj', 'project.pbxproj'), '');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: {
    first: { root: 'apps/first', projectType: 'application', architect: { serve: {}, build: {} } },
    second: { root: 'apps/second', projectType: 'application', targets: { serve: {}, build: {} } },
    library: { root: 'libs/ui', projectType: 'library', targets: { build: {} } },
  } }));
  for (const name of ['first', 'second']) {
    await mkdir(path.join(checkout, 'apps', name), { recursive: true });
    await writeFile(path.join(checkout, 'apps', name, 'main.ts'), 'export {};');
  }
  await mkdir(path.join(checkout, 'tools'), { recursive: true });
  await writeFile(path.join(checkout, 'tools', 'package.json'), '{"private":true}');
  await mkdir(path.join(checkout, 'node_modules', 'fake'), { recursive: true });
  await writeFile(path.join(checkout, 'node_modules', 'fake', 'package.json'), '{"name":"fake"}');
  await writeFile(path.join(checkout, 'codemagic.yaml'), 'workflows:\n  debug:\n    scripts:\n      - name: Build\n        script: npm run build\n');
  run('add', '-f', '.');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const sha = run('rev-parse', 'HEAD');
  const report = await inspectProjects({ checkout, sha });
  assert.deepEqual(report.apps.map(app => app.name), ['first', 'second']);
  assert.ok(report.apps.every(app => app.capabilities.web === 'STRUCTURE_VERIFIED'));
  assert.ok(report.apps.every(app => app.capabilities.ios === 'UNVERIFIED'));
  assert.ok(report.apps.every(app => app.evidence.some(fact => fact.relativePath === 'capacitor.config.json')));
  assert.ok(report.apps.every(app => app.packageManager === 'npm'));
  assert.equal(report.codemagic.status, 'declarative');
  assert.equal(report.codemagic.workflows[0].scripts[0].trust, 'NEEDS_REVIEW');
  assert.doesNotMatch(JSON.stringify(report), /writeFileSync|npm run build/);
  assert.ok(report.facts.every(fact => fact.repoSha === sha && /^[a-f0-9]{64}$/.test(fact.observed)));
  await assert.rejects(readFile(path.join(root, 'executed')), { code: 'ENOENT' });
  await assert.rejects(inspectProjects({ checkout, sha: '0'.repeat(40) }), { code: 'GIT_REFERENCE_UNAVAILABLE' });
  const catalogRoot = path.join(root, 'new-data');
  const entry = await addRepository(checkout, catalogRoot, 'first');
  const sibling = await addRepository(checkout, catalogRoot, 'second');
  assert.notEqual(sibling.id, entry.id);
  for (const saved of await listRepositories(catalogRoot)) {
    assert.deepEqual(saved.sourceGraph.repository.projects[0].apps.map(app => app.name), ['first', 'second']);
    assert.equal(saved.sourceGraph.repository.sha, sha);
    assert.deepEqual(saved.sourceGraph.repository.projects[0].apps[0].evidence,
      report.apps[0].evidence.map(fact => ({ path: fact.relativePath, sha256: fact.observed })));
  }
  const intent = { repositoryId: entry.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD' };
  const options = { root: catalogRoot, env: { PATH: process.env.PATH ?? '', HOME: root }, portProbe: async () => true, diskStat,
    runtimeResolver: async () => ({ version: process.versions.node, nodePath: '/node', npmCliPath: '/npm' }),
    registryPing: async () => ({ status: 'ok', authenticationVerified: false }) };
  const plan = await planSession(intent, options);
  assert.equal(plan.status, 'READY');
  assert.equal(plan.evidence.commitSha, sha);
  await writeFile(path.join(checkout, 'README.md'), 'new commit');
  run('add', 'README.md'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'next');
  // Um commit novo do mesmo app não pede recadastro: o plano inspeciona o commit escolhido.
  const next = await planSession(intent, options);
  assert.equal(next.status, 'READY');
  assert.notEqual(next.evidence.commitSha, sha);
});

test('inspector rejeita raízes Angular absolutas e traversal sem executar código', async t => {
  const root = await fixture(t), checkout = path.join(root, 'source');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'unsafe-root' }));
  await writeFile(path.join(checkout, 'package-lock.json'), '{}');
  await writeFile(path.join(checkout, 'yarn.lock'), '');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: {
    root: { root: '', projectType: 'application', targets: { serve: {}, build: {} } },
    missing: { root: 'apps/missing', projectType: 'application', targets: { serve: {}, build: {} } },
    absolute: { root: '/tmp/outside', projectType: 'application', targets: { serve: {}, build: {} } },
    traversal: { root: '../outside', projectType: 'application', targets: { serve: {}, build: {} } },
  } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const report = await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') });
  assert.deepEqual(report.apps.map(app => app.name), ['root']);
  assert.equal(report.apps[0].packageManager, null);
  assert.deepEqual(report.apps[0].lockfiles, ['package-lock.json', 'yarn.lock']);
  assert.deepEqual(report.issues.map(item => item.code), ['MULTIPLE_LOCKFILES', 'PACKAGE_MANAGER_UNVERIFIED', 'APP_ROOT_MISSING', 'INSPECTION_INVALID', 'INSPECTION_INVALID']);
});

test('inspector interrompe leitura de package.json acima do limite Git', async t => {
  const root = await fixture(t), checkout = path.join(root, 'oversized');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'oversized',
    description: 'x'.repeat(512 * 1024) }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: {
    projectType: 'application', targets: { serve: {}, build: {} },
  } } }));
  run('add', '.');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'oversized');
  await assert.rejects(inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') }), { code: 'INSPECTION_LIMIT' });
});

test('Codemagic desconhecido ou perigoso é declarado unsupported sem publicar comandos', () => {
  const unsupported = inspectCodemagic('workflows:\n  release:\n    publishing:\n      app_store_connect: {}\n    scripts:\n      - script: echo secret-value\n');
  assert.equal(unsupported.code, 'UNSUPPORTED_WORKFLOW_FIELD');
  assert.doesNotMatch(JSON.stringify(unsupported), /secret-value/);
  const ignoreFailure = inspectCodemagic('workflows:\n  release:\n    scripts:\n      - script: false\n        ignore_failure: true\n');
  assert.equal(ignoreFailure.code, 'UNSUPPORTED_WORKFLOW_FIELD');
  assert.deepEqual(ignoreFailure.fields, ['workflows.release.scripts.0']);
  const escape = inspectCodemagic('workflows:\n  debug:\n    working_directory: ../outside\n    scripts:\n      - script: npm run build\n');
  assert.equal(escape.code, 'UNSUPPORTED_WORKFLOW_FIELD');
  const untrustedId = inspectCodemagic('workflows:\n  "key:opaque-canary":\n    scripts:\n      - script: npm run build\n');
  assert.deepEqual(untrustedId.fields, ['workflows.<invalid-id>']);
  assert.doesNotMatch(JSON.stringify(untrustedId), /opaque-canary/);
});

test('cadastro e preflight usam a raiz do pacote dentro de um monorepo', async t => {
  const root = await fixture(t), checkout = path.join(root, 'source');
  await mkdir(path.join(checkout, 'apps', 'web'), { recursive: true });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  const appRoot = path.join(checkout, 'apps', 'web');
  await writeFile(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'nested-app', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(appRoot, '.node-version'), `${process.versions.node}\n`);
  await writeFile(path.join(appRoot, 'angular.json'), JSON.stringify({ projects: { web: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const entry = await addRepository(checkout, root, 'web');
  const intent = { repositoryId: entry.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD' };
  const plan = await planSession(intent, { root, env: { PATH: process.env.PATH ?? '', HOME: root }, portProbe: async () => true, diskStat,
    runtimeResolver: async workspace => {
      assert.equal(await readFile(path.join(workspace, '.node-version'), 'utf8'), `${process.versions.node}\n`);
      return { version: process.versions.node, nodePath: '/node', npmCliPath: '/npm' };
    },
    registryPing: async () => ({ status: 'ok', authenticationVerified: false }) });
  assert.equal(plan.status, 'READY', JSON.stringify(plan.items));
  assert.ok(plan.evidence.sourceGraph.facts.some(fact => fact.relativePath === 'apps/web/package.json'));
  assert.ok(plan.evidence.sourceGraph.facts.some(fact => fact.relativePath === 'apps/web/.node-version'));
  const seen = [];
  const coordinator = createSessionCoordinator({ root, planner: async () => plan,
    runtimeResolver: async work => { seen.push(work); return { version: process.versions.node, nodePath: '/node', npmCliPath: '/npm' }; },
    npmrcReader: async () => ({}), registryResolver: () => FALLBACK_REGISTRY_URL,
    installDependencies: async work => { seen.push(work); return { key: plan.evidence.dependencyKey }; },
    materializer: async ({ workspace }) => { seen.push(workspace); return { configDigest: plan.evidence.configDigest, env: {} }; },
    reservePort: async () => ({ port: 4200, release: async () => {} }),
    adapter: async ({ workspace }) => {
      seen.push(workspace);
      let finish; const completed = new Promise(resolve => { finish = resolve; });
      return { port: 4200, serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed,
        stop: async () => { finish({ status: 'STOPPED' }); return completed; } };
    } });
  const session = await coordinator.start(intent, { planDigest: plan.planDigest });
  assert.equal(session.state, 'RUNNING');
  assert.equal(seen.length, 4);
  assert.ok(seen.every(work => work.endsWith('/workspace/apps/web')));
  await coordinator.stop(session.id);
  await removeRepository(entry.id, root);
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ private: true, workspaces: ['apps/*'] }));
  run('add', 'package.json'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'workspace');
  const report = await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') });
  assert.ok(!report.issues.some(issue => issue.code === 'WORKSPACE_MANAGER_UNSUPPORTED'));
  assert.ok((await addRepository(checkout, root, 'web')).id);
});

test('inspector atribui metadados do workspace aos membros comprovados no SHA', async t => {
  const root = await fixture(t), checkout = path.join(root, 'monorepo');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  const workspace = { name: 'workspace', private: true, packageManager: 'pnpm@9.0.0', workspaces: ['apps/*'] };
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify(workspace));
  await writeFile(path.join(checkout, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  for (const name of ['first', 'second', 'outside']) {
    const directory = path.join(checkout, name === 'outside' ? 'examples' : 'apps', name);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'package.json'), JSON.stringify({ name,
      scripts: { start: `node -e "require('fs').writeFileSync('${path.join(root, 'executed')}', 'bad')"` } }));
    if (name === 'second') await writeFile(path.join(directory, 'ionic.config.json'), '{}');
    else await writeFile(path.join(directory, 'angular.json'), JSON.stringify({ projects: {
      [name]: { root: '.', projectType: 'application', targets: { serve: {}, build: {} } },
    } }));
  }
  await writeFile(path.join(checkout, 'apps/first/package-lock.json'), '{}');
  run('add', '.');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const sha = run('rev-parse', 'HEAD');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ ...workspace, packageManager: 'npm@10.0.0' }));
  const report = await inspectProjects({ checkout, sha });
  assert.deepEqual(report.apps.map(app => app.name), ['first', 'second', 'outside']);
  const [first, second, outside] = report.apps;
  assert.equal(first.packageManager, 'pnpm');
  assert.deepEqual(first.lockfiles, ['apps/first/package-lock.json', 'pnpm-lock.yaml']);
  assert.ok(report.issues.some(issue => issue.code === 'MULTIPLE_LOCKFILES' && issue.packageRoot === first.packageRoot));
  assert.ok(report.issues.some(issue => issue.code === 'PACKAGE_MANAGER_CONFLICT' && issue.packageRoot === first.packageRoot));
  assert.equal(second.packageManager, 'pnpm');
  assert.deepEqual(second.lockfiles, ['pnpm-lock.yaml']);
  assert.ok(second.evidence.some(fact => fact.relativePath === 'package.json' && fact.repoSha === sha));
  assert.equal(outside.packageManager, null);
  assert.deepEqual(outside.lockfiles, []);
  assert.ok(!report.issues.some(issue => issue.packageRoot === second.packageRoot));
  assert.equal(report.limits.scriptsExecuted, false);
  await assert.rejects(readFile(path.join(root, 'executed')), { code: 'ENOENT' });
});

test('app com engines.node pode ser cadastrado e planejado sem arquivo de versão', async t => {
  const root = await fixture(t), checkout = path.join(root, 'engine-app');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'engine-app', engines: { node: '>=18' }, scripts: { start: 'ng serve --port=4321' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { web: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const entry = await addRepository(checkout, root);
  const manifest = await loadRepositoryManifest(entry.id, root);
  assert.deepEqual(manifest.stages, { dev: { angularConfiguration: null } });
  assert.equal(manifest.devServer.port, 4321);
  const intent = { repositoryId: entry.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD' };
  const plan = await planSession(intent, { root, env: { PATH: process.env.PATH ?? '', HOME: root }, portProbe: async () => true, diskStat,
    runtimeResolver: async (workspace, manifest) => {
      assert.equal(manifest.nodeVersionSource.kind, 'engine');
      assert.equal(JSON.parse(await readFile(path.join(workspace, 'package.json'))).engines.node, '>=18');
      return { version: process.versions.node, nodePath: '/node', npmCliPath: '/npm' };
    }, registryPing: async () => ({ status: 'ok', authenticationVerified: false }) });
  assert.equal(plan.status, 'READY', JSON.stringify(plan.items));
});

test('ambientes vêm do projeto e podem ser editados', async t => {
  const root = await fixture(t), checkout = path.join(root, 'env-app');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'env-app', engines: { node: '>=18' }, scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { web: { projectType: 'application',
    targets: { serve: { options: { port: 4567 } }, build: { configurations: { development: {}, staging: {}, production: {} } } } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const entry = await addRepository(checkout, root);
  const manifest = await loadRepositoryManifest(entry.id, root);
  assert.deepEqual(Object.keys(manifest.stages), ['development', 'staging', 'production']);
  assert.equal(manifest.stages.staging.angularConfiguration, 'staging');
  assert.equal(manifest.devServer.port, 4567);
  await setRepositoryStages(entry.id, { dev: { angularConfiguration: 'development' }, product: { angularConfiguration: 'production' } }, root);
  const edited = await loadRepositoryManifest(entry.id, root);
  assert.deepEqual(Object.keys(edited.stages), ['dev', 'product']);
  await assert.rejects(setRepositoryStages(entry.id, { Dev: { angularConfiguration: null } }, root), { code: 'CONFIG_INVALID' });
  await assert.rejects(setRepositoryStages(entry.id, { android: { angularConfiguration: null } }, root), { code: 'CONFIG_INVALID' });
  assert.deepEqual(Object.keys((await loadRepositoryManifest(entry.id, root)).stages), ['dev', 'product']);
});

test('manifesto ausente de formato antigo devolve MANIFEST_INVALID', async t => {
  const root = await fixture(t);
  await assert.rejects(loadRepositoryManifest('old.profile-id', root), { code: 'MANIFEST_INVALID' });
  await assert.rejects(loadRepositoryManifest('local.unknown-000000000000', root), { code: 'MANIFEST_INVALID' });
  const report = await planSession({ repositoryId: 'old.profile-id', stage: 'dsv', platform: 'web', variant: '', sourceMode: 'ref', ref: 'main' }, { root });
  assert.equal(report.status, 'BLOCKED');
});

test('perfis nativos: flavor exato, e scheme só quando há um único compartilhado', () => {
  const app = { capabilities: { android: 'STRUCTURE_VERIFIED', ios: 'STRUCTURE_VERIFIED' }, native: {
    android: { flavors: [{ name: 'qa2' }, { name: 'Product' }] },
    ios: { container: 'ios/App/App.xcodeproj', schemes: ['Gallery'] },
  } };
  const platforms = nativePlatforms(app, { qa2: {}, product: {}, staging: {} });
  assert.deepEqual(platforms.android.flavorByStage, { qa2: 'qa2' });
  assert.equal(platforms.ios.scheme, 'Gallery');
  // Sem scheme compartilhado (ou com vários), o projeto segue suportado: o build usa o scheme escolhido no ambiente ou "App",
  // e o perfil nativo pode fixar outro. Projetos Capacitor normalmente não versionam xcshareddata.
  app.native.ios.schemes = [];
  assert.deepEqual(nativePlatforms(app, {}).ios, { workspace: 'ios/App/App.xcodeproj' });
  app.native.ios.schemes = ['App', 'Gallery'];
  assert.deepEqual(nativePlatforms(app, {}).ios, { workspace: 'ios/App/App.xcodeproj' });
  app.native.ios = null;
  assert.equal(nativePlatforms(app, {}).ios, null);
});

test('cadastro rejeita gerenciadores não suportados e lockfiles conflitantes', async t => {
  const root = await fixture(t);
  const git = await resolveBinary('git');
  for (const scenario of [
    { name: 'mixed-locks', manager: 'npm@10.0.0', locks: ['package-lock.json', 'yarn.lock'] },
    { name: 'bun-only', manager: 'bun@1.1.0', locks: ['bun.lock'] },
    { name: 'berry-sem-versao', manager: undefined, locks: ['yarn.lock'], yarnrc: true },
    { name: 'mismatch', manager: 'pnpm@9.15.0', locks: ['package-lock.json'] },
    { name: 'root-workspaces', manager: 'npm@10.0.0', locks: ['package-lock.json'], workspaces: ['apps/*'] },
  ]) {
    const checkout = path.join(root, scenario.name);
    await mkdir(checkout);
    const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
    run('init', '-q');
    await writeFile(path.join(checkout, 'package.json'), JSON.stringify({
      name: scenario.name, packageManager: scenario.manager, ...(scenario.workspaces ? { workspaces: scenario.workspaces } : {}),
    }));
    await writeFile(path.join(checkout, '.nvmrc'), `${process.versions.node}\n`);
    await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({
      projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } },
    }));
    for (const lockfile of scenario.locks) await writeFile(path.join(checkout, lockfile), '');
    if (scenario.yarnrc) await writeFile(path.join(checkout, '.yarnrc.yml'), 'nodeLinker: node-modules\n');
    run('add', '.');
    run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
    await assert.rejects(addRepository(checkout, root), { code: 'PACKAGE_LAYOUT_UNSUPPORTED' }, scenario.name);
  }
});

test('preflight de cadastro legado bloqueia workspace não suportado', async t => {
  const root = await fixture(t), checkout = path.join(root, 'legacy-workspace');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'legacy-workspace' }));
  await writeFile(path.join(checkout, '.nvmrc'), `${process.versions.node}\n`);
  await writeFile(path.join(checkout, 'package-lock.json'), '{}');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({
    projects: { web: { projectType: 'application', targets: { serve: {}, build: {} } } },
  }));
  run('add', '.');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'initial');
  const entry = await addRepository(checkout, root);
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({
    name: 'legacy-workspace', workspaces: ['apps/*'],
  }));
  run('add', 'package.json');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'workspace');
  const commitSha = run('rev-parse', 'HEAD');
  const manifestPath = path.join(root, 'projects', entry.id, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.inspectedSha = commitSha;
  await writeFile(manifestPath, JSON.stringify(manifest));
  const catalogPath = path.join(root, 'catalog.json');
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
  catalog.repositories[0].sourceGraph.repository.sha = commitSha;
  await writeFile(catalogPath, JSON.stringify(catalog));
  const plan = await planSession({
    repositoryId: entry.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD',
  }, { root, env: { PATH: process.env.PATH ?? '', HOME: root }, portProbe: async () => true, diskStat });
  assert.equal(plan.status, 'BLOCKED');
  assert.equal(plan.items.find(item => item.id === 'branch').code, 'PACKAGE_LAYOUT_UNSUPPORTED');
  assert.equal(plan.planDigest, null);
});

test('quarto projeto Ionic desconhecido é descoberto e cadastrado sem editar o core', async t => {
  const root = await fixture(t), checkout = path.join(root, 'fourth-ionic');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({
    name: 'fourth-ionic', scripts: { start: 'ionic serve', build: 'ionic build' },
  }));
  await writeFile(path.join(checkout, '.nvmrc'), `${process.versions.node}\n`);
  await writeFile(path.join(checkout, 'package-lock.json'), '{"lockfileVersion":3}');
  await writeFile(path.join(checkout, 'ionic.config.json'), '{"name":"fourth-ionic"}');
  await writeFile(path.join(checkout, 'capacitor.config.json'), '{"appId":"example.fourth","appName":"Fourth"}');
  run('add', '.');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const sha = run('rev-parse', 'HEAD');
  const report = await inspectProjects({ checkout, sha });
  assert.equal(report.apps.length, 1);
  assert.equal(report.apps[0].kind, 'ionic');
  assert.equal(report.sourceGraph.repository.sha, sha);
  assert.deepEqual(report.sourceGraph.repository.projects[0].apps.map(app => app.name), ['fourth-ionic']);
  assert.equal(report.sourceGraph.connection.credentialState, 'NOT_INSPECTED');
  assert.equal(report.limits.scriptsExecuted, false);
  const entry = await addRepository(checkout, root);
  assert.match(entry.id, /^local\.fourth-ionic-/);
  const saved = (await listRepositories(root)).find(item => item.id === entry.id);
  assert.equal(saved.sourceGraph.repository.sha, sha);
  assert.equal(saved.sourceGraph.repository.projects[0].apps[0].name, 'fourth-ionic');
  const plan = await planSession({
    repositoryId: entry.id, stage: 'dev', platform: 'web', variant: '', sourceMode: 'ref', ref: 'HEAD',
  }, {
    root, env: { PATH: process.env.PATH ?? '', HOME: root }, portProbe: async () => true, diskStat,
    runtimeResolver: async () => ({ version: process.versions.node, nodePath: '/node', npmCliPath: '/npm' }),
    registryPing: async () => ({ status: 'ok', authenticationVerified: false }),
  });
  assert.equal(plan.status, 'READY', JSON.stringify(plan.items));
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'fourth-ionic', scripts: { build: 'ionic build' } }));
  run('add', 'package.json');
  run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'missing serve');
  const withoutServe = await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') });
  assert.equal(withoutServe.apps[0].capabilities.web, 'NEEDS_REVIEW');
});

test('app Ionic com script "dev" só vira web verificado quando o projeto traz o contrato', async t => {
  const root = await fixture(t), checkout = path.join(root, 'vite-ionic');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'vite-ionic', scripts: { dev: 'vite', build: 'vite build' } }));
  await writeFile(path.join(checkout, 'package-lock.json'), '{"lockfileVersion":3}');
  await writeFile(path.join(checkout, 'capacitor.config.json'), '{"appId":"example.vite","appName":"Vite"}');
  const commit = message => { run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message); return run('rev-parse', 'HEAD'); };
  const without = await inspectProjects({ checkout, sha: commit('sem contrato') });
  assert.equal(without.apps[0].capabilities.web, 'NEEDS_REVIEW');
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dev: { web: { scripts: ['dev'], port: 5173 } } } }));
  const withContract = await inspectProjects({ checkout, sha: commit('com contrato') });
  assert.equal(withContract.apps[0].capabilities.web, 'STRUCTURE_VERIFIED');
  // A contract that only describes a native build does not say how to run on the web.
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dev: { android: { scripts: ['build'] } } } }));
  const nativeOnly = await inspectProjects({ checkout, sha: commit('só nativo') });
  assert.equal(nativeOnly.apps[0].capabilities.web, 'NEEDS_REVIEW');
});

test('app Angular com contrato no commit traz o resumo do que ele configura; contrato inválido diz a linha e a propriedade', async t => {
  const root = await fixture(t), checkout = path.join(root, 'source');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'angular-app', scripts: { start: 'ng serve', 'start:prod': 'ng serve -c production' } }));
  await writeFile(path.join(checkout, 'package-lock.json'), '{"lockfileVersion":3}');
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', architect: { serve: {}, build: {} } } } }));
  const commit = async contract => {
    await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify(contract));
    run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'c');
    return (await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') })).apps[0];
  };
  const app = await commit({ schemaVersion: 3, install: 'install:ci', environments: { dsv: { name: 'Dev', web: { scripts: ['gerar', 'start'] } }, prod: { name: 'Produção', web: { scripts: ['start:prod'] }, android: { scripts: ['build'] } } } });
  assert.equal(app.kind, 'angular');
  assert.deepEqual(app.contract.platforms, ['web', 'android']);
  assert.deepEqual(app.contract.environments, { dsv: { name: 'Dev' }, prod: { name: 'Produção' } });
  assert.equal(app.contract.install, 'install:ci');
  assert.deepEqual(app.install, { manager: 'npm', command: 'npm run install:ci', custom: true });
  const invalid = await commit({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['a'], command: 'npm run a && npm run b' } } } });
  assert.match(invalid.contract.invalid, /Linha \d+, "environments\.dsv\.web\.command": a propriedade "command" não existe aqui/);
});
