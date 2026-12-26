import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, writeFile, readFile, readdir, lstat, realpath, symlink } from 'node:fs/promises';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { installCommand } from '../../../../../../src/contexts/toolchain/domain/install-command.mjs';
import { angularCliPath } from '../../../../../../src/contexts/toolchain/infrastructure/web/angular-cli.mjs';
import { nativeEnv } from '../../../../../../src/contexts/build/infrastructure/native/compile/build/native-env.mjs';
import { installFor } from '../../../../../../src/contexts/sessions/application/plan/code/revision-facts.mjs';
import { stageGitSource } from '../../../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs';
import { inspectProjects } from '../../../../../../src/contexts/projects/application/registration/inspect-projects.mjs';
import { installSpec, packageLayoutProblem } from '../../../../../../src/contexts/projects/domain/layout/package-layout.mjs';
import { parseProjectContract } from '../../../../../../src/contexts/projects/application/contract/reading/project-contract.mjs';
import { projectInstallCommand } from '../../../../../../src/contexts/projects/application/contract/reading/contract-fields.mjs';
import { dependencyKey } from '../../../../../../src/contexts/source/infrastructure/dependencies/key/dependency-key.mjs';
import { ensureDependencies } from '../../../../../../src/contexts/source/infrastructure/dependencies/cache/deps-cache.mjs';
import { npmFailureCode, runInstaller } from '../../../../../../src/contexts/source/infrastructure/dependencies/install/dependency-installer.mjs';

test('o comando padrão de instalação vem do gerenciador, do Berry e do lockfile', () => {
  assert.deepEqual(installCommand({ manager: 'npm' }), ['npm', 'ci', '--ignore-scripts']);
  assert.deepEqual(installCommand({ manager: 'npm', locked: false }), ['npm', 'install', '--ignore-scripts']);
  assert.deepEqual(installCommand({ manager: 'yarn' }), ['yarn', 'install', '--frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(installCommand({ manager: 'yarn', berry: true }), ['yarn', 'install', '--immutable', '--mode=skip-build']);
  assert.deepEqual(installCommand({ manager: 'pnpm' }), ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(installCommand({ manager: 'pnpm', locked: false }), ['pnpm', 'install', '--no-frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(installCommand({ manager: 'pnpm', command: ['make', 'deps'] }), ['make', 'deps']);
});

const project = (root, extra = {}) => ({ root, workspaceRoot: null, packageManager: 'npm', packageManagerSpec: null, yarnBerry: false, lockfiles: [], status: 'STANDALONE', ...extra });

test('installSpec acha raiz, membros, lockfile e versão; app de Nx roda na pasta do app', () => {
  const layout = { projects: [
    project('.', { packageManager: 'pnpm', packageManagerSpec: 'pnpm@9.1.0+sha512.abc', lockfiles: ['pnpm-lock.yaml'] }),
    project('apps/web', { workspaceRoot: '.', packageManager: 'pnpm', packageManagerSpec: 'pnpm@9.1.0+sha512.abc', lockfiles: ['pnpm-lock.yaml'], status: 'WORKSPACE' }),
    project('libs/ui', { workspaceRoot: '.', packageManager: 'pnpm', packageManagerSpec: 'pnpm@9.1.0+sha512.abc', lockfiles: ['pnpm-lock.yaml'], status: 'WORKSPACE' }),
    project('tools', { packageManager: 'yarn', lockfiles: ['tools/yarn.lock'] }),
  ] };
  assert.deepEqual(installSpec(layout, 'apps/web'), { manager: 'pnpm', version: '9.1.0', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web', 'libs/ui'] });
  assert.deepEqual(installSpec(layout, 'tools', ['make', 'deps']), { manager: 'yarn', version: '1.22.22', berry: false, root: '.', lockfile: 'yarn.lock', members: [], command: ['make', 'deps'] });
  assert.deepEqual(installSpec({ projects: [project('.')] }, '.'), { manager: 'npm', version: null, berry: false, root: '.', lockfile: null, members: [] });
});

test('layout que não dá para decidir continua bloqueado com a correção dita', () => {
  const report = (item, issues = []) => ({ packageLayout: { projects: [item] }, issues });
  const app = { packageRoot: '.' };
  assert.equal(packageLayoutProblem(report(project('.', { packageManager: 'pnpm', status: 'STANDALONE' })), app), null);
  assert.equal(packageLayoutProblem(report(project('.', { packageManager: 'yarn', packageManagerSpec: 'yarn@4.1.0', yarnBerry: true })), app), null);
  assert.match(packageLayoutProblem(report(project('.', { packageManager: 'bun' })), app), /bun ainda não é suportado/);
  assert.match(packageLayoutProblem(report(project('.', { packageManager: 'yarn', yarnBerry: true })), app), /yarn moderno sem "packageManager"/);
  assert.match(packageLayoutProblem(report(project('.', { status: 'NEEDS_REVIEW' })), app), /revisão/);
  assert.match(packageLayoutProblem(report(project('.'), [{ code: 'WORKSPACE_ROOT_APP_REVIEW_REQUIRED', packageRoot: '.' }]), app), /raiz de um workspace; cadastre um app/);
  for (const [code, fix] of [['WORKSPACE_PATTERN_UNSUPPORTED', /apps\/\*/], ['NESTED_WORKSPACE_REVIEW_REQUIRED', /único workspace/], ['PACKAGE_MANAGER_CONFLICT', /lockfile do gerenciador declarado/],
    ['MULTIPLE_LOCKFILES', /mantenha só o do gerenciador/], ['PACKAGE_MANAGER_UNKNOWN', /"yarn@x" ou "pnpm@x"/]]) {
    assert.match(packageLayoutProblem(report(project('.', { status: 'NEEDS_REVIEW', issues: [code] })), app), fix, code);
  }
});

test('install do contrato é o nome de um script e vira o comando de instalação', () => {
  const base = { schemaVersion: 3, environments: { dev: { web: { scripts: ['start'] } } } };
  const parsed = parseProjectContract(JSON.stringify({ ...base, install: 'install:ci' }));
  assert.deepEqual(projectInstallCommand(parsed), ['npm', 'run', 'install:ci']);
  assert.equal(projectInstallCommand(parseProjectContract(JSON.stringify(base))), undefined);
  assert.throws(() => parseProjectContract(JSON.stringify({ ...base, install: 'a && b' })), { code: 'PROJECT_CONTRACT_INVALID' });
  assert.throws(() => parseProjectContract(JSON.stringify({ ...base, install: { command: 'pnpm install' } })), { code: 'PROJECT_CONTRACT_INVALID' });
});

async function workspaceTree(root, name, { lock = 'pnpm-lock.yaml' } = {}) {
  const base = path.join(root, name);
  await mkdir(path.join(base, 'apps/web'), { recursive: true });
  await mkdir(path.join(base, 'libs/ui'), { recursive: true });
  await writeFile(path.join(base, 'package.json'), JSON.stringify({ name: 'root', private: true, workspaces: ['apps/*', 'libs/*'] }));
  await writeFile(path.join(base, 'apps/web/package.json'), JSON.stringify({ name: 'web', dependencies: { a: '1.0.0' } }));
  await writeFile(path.join(base, 'libs/ui/package.json'), JSON.stringify({ name: 'ui', dependencies: { b: '1.0.0' } }));
  await writeFile(path.join(base, lock), 'lock v1');
  return base;
}

test('a chave de dependências muda com cada componente da instalação', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'ws');
  const app = path.join(base, 'apps/web');
  const install = { manager: 'pnpm', version: '10.34.9', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web', 'libs/ui'] };
  const key = (overrides = {}) => dependencyKey(app, '22.0.0', 'https://registry.example/', { ...install, ...overrides }).then(item => item.key);
  const initial = await key();
  assert.equal(initial, await key());
  const changed = new Set([initial]);
  const expectChange = async (label, value) => { assert.ok(!changed.has(value), label); changed.add(value); };
  await expectChange('gerenciador', await key({ manager: 'yarn', lockfile: 'pnpm-lock.yaml' }));
  await expectChange('versão', await key({ version: '10.34.8' }));
  await expectChange('berry', await key({ berry: true }));
  await expectChange('comando do projeto', await key({ command: ['make', 'deps'] }));
  await writeFile(path.join(base, '.npmrc'), 'legacy-peer-deps=true\n');
  await expectChange('.npmrc do projeto', await key());
  await writeFile(path.join(base, 'libs/ui/package.json'), JSON.stringify({ name: 'ui', dependencies: { b: '2.0.0' } }));
  await expectChange('manifesto de membro', await key());
  await writeFile(path.join(base, 'package.json'), JSON.stringify({ name: 'root', private: true, workspaces: ['apps/*'] }));
  await expectChange('manifesto da raiz', await key());
  await writeFile(path.join(base, 'pnpm-lock.yaml'), 'lock v2');
  await expectChange('lockfile', await key());
  await writeFile(path.join(base, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
  await expectChange('pnpm-workspace.yaml', await key());
  await writeFile(path.join(base, '.yarnrc.yml'), 'nodeLinker: pnp\n');
  await expectChange('.yarnrc.yml', await key());
  assert.notEqual(await key(), (await dependencyKey(app, '24.0.0', 'https://registry.example/', install)).key);
  assert.notEqual(await key(), (await dependencyKey(app, '22.0.0', 'https://other.example/', install)).key);
});

const managerScript = calls => `
const fs = require('node:fs'), path = require('node:path');
const calls = ${JSON.stringify(calls)};
fs.appendFileSync(calls, JSON.stringify({ argv: process.argv.slice(2), cwd: path.basename(process.cwd()),
  files: fs.readdirSync('.').sort(), npmrc: fs.readFileSync('.npmrc', 'utf8'), rc: fs.existsSync('.yarnrc.yml') ? fs.readFileSync('.yarnrc.yml', 'utf8') : null,
  member: fs.readFileSync('apps/web/package.json', 'utf8').length > 0, ci: process.env.CI, scopeToken: process.env.MR_SCOPE_TOKEN_0 || null, strict: process.env.YARN_STRICT_SSL ?? process.env.YARN_ENABLE_STRICT_SSL ?? null }) + '\\n');
fs.mkdirSync('node_modules/dep', { recursive: true }); fs.writeFileSync('node_modules/dep/index.js', 'module.exports = "root"');
fs.mkdirSync('apps/web/node_modules/leaf', { recursive: true }); fs.writeFileSync('apps/web/node_modules/leaf/index.js', 'module.exports = "leaf"');
`;

async function fakeNpm(root) {
  const script = path.join(root, 'fake-npm.cjs');
  await writeFile(script, `
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(root, 'npm-calls'))}, JSON.stringify(args) + '\\n');
const spec = args.find(arg => /^(pnpm|yarn|@yarnpkg\\/cli-dist)@/.test(arg));
if (spec) {
  const name = spec.slice(0, spec.lastIndexOf('@'));
  const bin = name === 'pnpm' ? 'pnpm.cjs' : 'yarn.js';
  fs.mkdirSync('node_modules/' + name + '/bin', { recursive: true });
  fs.writeFileSync('node_modules/' + name + '/package.json', JSON.stringify({ name, bin: { [name === 'pnpm' ? 'pnpm' : 'yarn']: 'bin/' + bin } }));
  fs.writeFileSync('node_modules/' + name + '/bin/' + bin, ${JSON.stringify(managerScript(path.join(root, 'calls')))});
} else {
  fs.mkdirSync('node_modules/dep', { recursive: true }); fs.writeFileSync('node_modules/dep/index.js', 'module.exports = "root"');
  fs.mkdirSync('apps/web/node_modules/leaf', { recursive: true }); fs.writeFileSync('apps/web/node_modules/leaf/index.js', 'module.exports = "leaf"');
}`);
  return script;
}

async function session(root, name, source, files = {}) {
  const workspace = path.join(root, 'sessions', name, 'workspace');
  await mkdir(path.dirname(workspace), { recursive: true });
  await cp(source, workspace, { recursive: true });
  for (const [file, content] of Object.entries(files)) await writeFile(path.join(workspace, file), content);
  return workspace;
}

const readCalls = async file => (await readFile(file, 'utf8')).trim().split('\n').map(line => JSON.parse(line));

test('pnpm: o gerenciador é instalado uma vez, a cópia leva só o necessário e o .npmrc é o do Runner', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src');
  await writeFile(path.join(base, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
  await writeFile(path.join(base, '.npmrc'), 'registry=https://repo.example/\n//repo.example/:_authToken=REPO-SECRET\n');
  await writeFile(path.join(base, 'README.md'), 'ignorado');
  const calls = path.join(root, 'calls');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'pnpm', version: '10.34.9', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web', 'libs/ui'] };
  const first = await session(root, 'one', base), second = await session(root, 'two', base);
  const installed = await ensureDependencies(path.join(first, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
  const [call] = await readCalls(calls);
  assert.deepEqual(call.argv, ['install', '--frozen-lockfile', '--ignore-scripts']);
  assert.deepEqual(call.files.filter(name => !name.startsWith('.npmrc')), ['apps', 'libs', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
  assert.match(call.npmrc, /^registry=https:\/\/registry\.example\/\n/);
  assert.doesNotMatch(call.npmrc, /REPO-SECRET|repo\.example/);
  assert.equal(call.ci, 'true');
  assert.ok(!(await readdir(path.join(root, 'deps', installed.key))).includes('.npmrc'));
  for (const name of ['one', 'two']) {
    const workspace = name === 'one' ? first : second;
    if (name === 'two') await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
    assert.ok((await lstat(path.join(workspace, 'node_modules'))).isSymbolicLink());
    assert.ok((await lstat(path.join(workspace, 'apps/web/node_modules'))).isSymbolicLink());
    assert.equal(await realpath(path.join(workspace, 'apps/web/node_modules/leaf/index.js')), path.join(root, 'deps', installed.key, 'apps/web/node_modules/leaf/index.js'));
  }
  assert.equal((await readCalls(calls)).length, 1);
  assert.equal((await readCalls(path.join(root, 'npm-calls'))).filter(args => args.includes('pnpm@10.34.9')).length, 1);
});

test('yarn Berry usa node-modules na cópia temporária sem mexer no repositório e instala @yarnpkg/cli-dist', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
  const rc = 'nodeLinker: pnp\nyarnPath: .yarn/releases/yarn-4.cjs\nnpmRegistryServer: "https://repo.example"\n';
  await writeFile(path.join(base, '.yarnrc.yml'), rc);
  const calls = path.join(root, 'calls');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '4.9.2', berry: true, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'] };
  const workspace = await session(root, 'one', base);
  await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
  const [call] = await readCalls(calls);
  assert.deepEqual(call.argv, ['install', '--immutable', '--mode=skip-build']);
  assert.match(call.rc, /nodeLinker: node-modules/);
  assert.doesNotMatch(call.rc, /pnp|yarnPath/);
  assert.match(call.rc, /npmRegistryServer/);
  assert.equal(await readFile(path.join(base, '.yarnrc.yml'), 'utf8'), rc);
  assert.ok((await readCalls(path.join(root, 'npm-calls'))).some(args => args.includes('@yarnpkg/cli-dist@4.9.2')));
});

test('install.command do projeto roda no lugar do padrão e o cache continua', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
  const calls = path.join(root, 'calls');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '1.22.22', berry: false, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'], command: ['yarn', 'install', '--network-timeout', '1000'] };
  const one = await session(root, 'one', base), two = await session(root, 'two', base);
  const first = await ensureDependencies(path.join(one, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
  const second = await ensureDependencies(path.join(two, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
  assert.equal(first.key, second.key);
  const recorded = await readCalls(calls);
  assert.equal(recorded.length, 1);
  assert.deepEqual(recorded[0].argv, ['install', '--network-timeout', '1000']);
});

test('npm workspace instala na raiz e liga o node_modules do app', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'package-lock.json' });
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'npm', version: null, berry: false, root: '../..', lockfile: 'package-lock.json', members: ['apps/web', 'libs/ui'] };
  const workspace = await session(root, 'one', base);
  await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install });
  assert.deepEqual((await readCalls(path.join(root, 'npm-calls')))[0].slice(0, 2), ['ci', '--ignore-scripts']);
  assert.ok((await lstat(path.join(workspace, 'node_modules'))).isSymbolicLink());
  assert.ok((await lstat(path.join(workspace, 'apps/web/node_modules'))).isSymbolicLink());
});

test('app de workspace pnpm em apps/<x> mostra o gerenciador e o comando que o plano usa', async t => {
  const root = await fixture(t), checkout = path.join(root, 'nx');
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  await mkdir(path.join(checkout, 'apps/web'), { recursive: true });
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'root', private: true, packageManager: 'pnpm@9.1.0' }));
  await writeFile(path.join(checkout, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
  await writeFile(path.join(checkout, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  await writeFile(path.join(checkout, 'apps/web/package.json'), '{"name":"web"}');
  await writeFile(path.join(checkout, 'apps/web/angular.json'), JSON.stringify({ projects: { web: { root: '.', projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const report = await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') });
  const [app] = report.apps;
  assert.deepEqual(app.install, { manager: 'pnpm', command: 'pnpm install --frozen-lockfile --ignore-scripts', custom: false });
  assert.equal(packageLayoutProblem(report, app), null);
  assert.deepEqual(installSpec(report.packageLayout, app.packageRoot), { manager: 'pnpm', version: '9.1.0', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web'] });
});

test('Berry sem lockfile instala sem --immutable e leva os escopos ao .yarnrc.yml sem gravar o token', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'unused.txt' });
  const calls = path.join(root, 'calls');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '4.9.2', berry: true, root: '../..', lockfile: null, members: ['apps/web'] };
  const workspace = await session(root, 'one', base);
  const options = { root, mode: 'web', install, token: 'SENTINEL-1234567890', scopes: { '@acme:registry': 'https://registry.example/acme/' } };
  const result = await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', options);
  assert.equal(result.lockfileAbsent, true);
  const [call] = await readCalls(calls);
  assert.deepEqual(call.argv, ['install', '--no-immutable', '--mode=skip-build']);
  assert.match(call.rc, /npmScopes:\n {2}acme:\n {4}npmRegistryServer: https:\/\/registry\.example\/acme\//);
  assert.match(call.rc, /npmAuthToken: \$\{MR_SCOPE_TOKEN_0\}/);
  assert.doesNotMatch(call.rc, /SENTINEL/);
  assert.equal(call.scopeToken, 'SENTINEL-1234567890');
  const cached = await readFile(path.join(root, 'deps', result.key, '.yarnrc.yml'), 'utf8');
  assert.doesNotMatch(cached, /SENTINEL/);
});

test('cancelar a instalação do pnpm encerra o gerenciador e não deixa cache', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src');
  const started = path.join(root, 'started');
  const script = path.join(root, 'fake-npm.cjs');
  await writeFile(script, `
const fs = require('node:fs');
const spec = process.argv.find(arg => /^pnpm@/.test(arg));
if (spec) {
  fs.mkdirSync('node_modules/pnpm/bin', { recursive: true });
  fs.writeFileSync('node_modules/pnpm/package.json', JSON.stringify({ name: 'pnpm', bin: { pnpm: 'bin/pnpm.cjs' } }));
  fs.writeFileSync('node_modules/pnpm/bin/pnpm.cjs', "require('node:fs').writeFileSync(" + ${JSON.stringify(JSON.stringify(started))} + ", 'yes'); setInterval(() => {}, 1000)");
}`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  const install = { manager: 'pnpm', version: '10.34.9', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web'] };
  const workspace = await session(root, 'one', base);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const pending = ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install, signal: controller.signal });
  for (let i = 0; i < 100 && !(await readFile(started, 'utf8').catch(() => null)); i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(await readFile(started, 'utf8'), 'yes');
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(await readdir(path.join(root, 'deps')), []);
});

test('npmFailureCode reconhece lockfile fora de sincronia e credencial de pnpm e yarn', () => {
  assert.equal(npmFailureCode('ERR_PNPM_OUTDATED_LOCKFILE Cannot install with "frozen-lockfile"'), 'DEPENDENCY_LOCK_OUT_OF_SYNC');
  assert.equal(npmFailureCode('error Your lockfile needs to be updated, but yarn was run with `--frozen-lockfile`.'), 'DEPENDENCY_LOCK_OUT_OF_SYNC');
  assert.equal(npmFailureCode('YN0028: The lockfile would have been modified by this install'), 'DEPENDENCY_LOCK_OUT_OF_SYNC');
  assert.equal(npmFailureCode('ERR_PNPM_FETCH_401 GET https://registry.example/x: Unauthorized - 401'), 'REGISTRY_AUTH_MISSING');
  assert.equal(npmFailureCode('error An unexpected error occurred: "https://registry.example/x: Request failed \\"401 Unauthorized\\""'), 'REGISTRY_AUTH_MISSING');
  assert.equal(npmFailureCode('YN0035: Package not found (404)'), 'DEPENDENCY_INSTALL_FAILED');
});

test('disco cheio na instalação vira DEPENDENCY_DISK_FULL, sem a linha interna do instalador como causa', async () => {
  assert.equal(npmFailureCode('npm warn tar TAR_ENTRY_ERROR ENOSPC: no space left on device, write\nnpm error code E404'), 'DEPENDENCY_DISK_FULL');
  assert.equal(npmFailureCode('ERR_PNPM_ENOSPC  No space left on device'), 'DEPENDENCY_DISK_FULL');
  const failing = ['-e', 'console.error("npm warn tar TAR_ENTRY_ERROR ENOSPC: no space left on device, write"); process.exit(1)'];
  await assert.rejects(runInstaller(process.execPath, failing, { cwd: process.cwd(), env: process.env }), error => {
    assert.equal(error.code, 'DEPENDENCY_DISK_FULL');
    assert.equal(error.details.cause, undefined);
    assert.match(error.details.output.join('\n'), /ENOSPC/);
    return true;
  });
});

test('a instalação para assim que o disco fica crítico, sem esperar o instalador falhar sozinho', async () => {
  const started = Date.now();
  await assert.rejects(runInstaller(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: process.cwd(), env: process.env, freeBytes: async () => 100 * 1024 ** 2 }), { code: 'DEPENDENCY_DISK_FULL' });
  assert.ok(Date.now() - started < 10000);
  await runInstaller(process.execPath, ['-e', ''], { cwd: process.cwd(), env: process.env, freeBytes: async () => 50 * 1024 ** 3 });
});

test('Angular CLI hoisted na raiz do workspace é achada a partir da pasta do app', async t => {
  const root = await fixture(t), app = path.join(root, 'workspace/apps/web');
  await mkdir(app, { recursive: true });
  const own = path.join(app, 'node_modules/@angular/cli/bin');
  assert.equal(await angularCliPath(app, root), path.join(app, 'node_modules/@angular/cli/bin/ng.js'));
  const hoisted = path.join(root, 'workspace/node_modules/@angular/cli/bin');
  await mkdir(hoisted, { recursive: true }); await writeFile(path.join(hoisted, 'ng.js'), '');
  assert.equal(await angularCliPath(app, root), path.join(hoisted, 'ng.js'));
  await mkdir(own, { recursive: true }); await writeFile(path.join(own, 'ng.js'), '');
  assert.equal(await angularCliPath(app, root), path.join(own, 'ng.js'));
});

test('a chave do Plan (cópia do preflight) é a mesma do Start (cópia da sessão) num workspace pnpm', async t => {
  const root = await fixture(t), checkout = path.join(root, 'repo');
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  await mkdir(path.join(checkout, 'apps/web'), { recursive: true });
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'root', private: true, packageManager: 'pnpm@9.1.0' }));
  await writeFile(path.join(checkout, 'pnpm-workspace.yaml'), "packages:\n  - 'apps/*'\n");
  await writeFile(path.join(checkout, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n');
  await writeFile(path.join(checkout, 'apps/web/package.json'), '{"name":"web","dependencies":{"a":"1.0.0"}}');
  await writeFile(path.join(checkout, 'apps/web/angular.json'), JSON.stringify({ projects: { web: { root: '.', projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const sha = run('rev-parse', 'HEAD');
  const repository = { checkoutPath: checkout, manifest: { packageRoot: 'apps/web' } };
  const install = await installFor(repository, sha, null);
  const keys = [];
  for (const place of ['preflight/snapshot/workspace', 'sessions/one/workspace']) {
    const destination = path.join(root, place);
    await mkdir(path.dirname(destination), { recursive: true });
    await stageGitSource({ root: checkout, sha, destination });
    keys.push((await dependencyKey(path.join(destination, 'apps/web'), '22.0.0', 'https://registry.example/', install)).key);
  }
  assert.equal(keys[0], keys[1]);
  assert.equal(install.manager, 'pnpm');
  assert.equal(install.members.join(), 'apps/web');
});

async function userConfig(t, root, content) {
  const file = path.join(root, 'user-npmrc');
  await writeFile(file, content);
  // npm run exports the user's own choices as npm_config_*; the test needs the Runner to see none.
  const names = ['NPM_CONFIG_USERCONFIG', 'npm_config_strict_ssl'];
  const previous = names.map(name => process.env[name]);
  process.env.NPM_CONFIG_USERCONFIG = file;
  delete process.env.npm_config_strict_ssl;
  t.after(() => names.forEach((name, index) => { if (previous[index] === undefined) delete process.env[name]; else process.env[name] = previous[index]; }));
}

for (const [label, berry] of [['yarn clássico', false], ['yarn Berry', true]]) {
  test(`o relaxamento de TLS por cadeia incompleta chega ao ${label} como chega ao npm`, async t => {
    const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
    await userConfig(t, root, '');
    const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
    const install = { manager: 'yarn', version: berry ? '4.9.2' : '1.22.22', berry, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'] };
    const workspace = await session(root, 'one', base);
    await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install, chainError: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' });
    assert.equal((await readCalls(path.join(root, 'calls')))[0].strict, 'false');
  });
}

test('token de escopo vem só da chave com o mesmo host, nunca de um host maior', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
  await userConfig(t, root, '//registry.example.com/:_authToken=LONGER-HOST-TOKEN\n');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '4.9.2', berry: true, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'] };
  const workspace = await session(root, 'one', base);
  await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://main.example/', { root, mode: 'web', install, token: 'MAIN-TOKEN-123456', scopes: { '@acme:registry': 'https://registry.example/acme/' } });
  const [call] = await readCalls(path.join(root, 'calls'));
  assert.match(call.rc, /npmRegistryServer: https:\/\/registry\.example\/acme\//);
  assert.doesNotMatch(call.rc, /npmAuthToken/);
  assert.equal(call.scopeToken, null);
});

test('.yarnrc.yml que não é um objeto YAML falha com a frase do produto', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
  await userConfig(t, root, '');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '4.9.2', berry: true, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'] };
  for (const content of ['- a\n- b\n', 'a: [unclosed\n', 'just text\n']) {
    const workspace = await session(root, `rc-${content.length}`, base, { '.yarnrc.yml': content });
    await assert.rejects(ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://registry.example/', { root, mode: 'web', install }), { code: 'YARN_CONFIG_INVALID' }, content);
  }
});

test('membro do workspace ausente ou link simbólico falha com o código do layout, sem erro cru', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src');
  const app = path.join(base, 'apps/web');
  const install = { manager: 'pnpm', version: '10.34.9', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web', 'libs/missing'] };
  await assert.rejects(dependencyKey(app, '22.0.0', 'https://registry.example/', install), error => error.code === 'PACKAGE_LAYOUT_UNSUPPORTED' && /libs\/missing/.test(error.details.reason));
  await mkdir(path.join(base, 'libs/linked'), { recursive: true });
  await symlink(path.join(base, 'libs/ui/package.json'), path.join(base, 'libs/linked/package.json'));
  await assert.rejects(dependencyKey(app, '22.0.0', 'https://registry.example/', { ...install, members: ['apps/web', 'libs/linked'] }), { code: 'PATH_ESCAPE' });
});

test('a página mostra o comando sem lockfile que o plano realmente roda', async t => {
  const root = await fixture(t), checkout = path.join(root, 'nolock');
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8' }).trim();
  await mkdir(checkout);
  run('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'solo', packageManager: 'pnpm@9.1.0' }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { solo: { root: '.', projectType: 'application', targets: { serve: {}, build: {} } } } }));
  run('add', '.'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'source');
  const [app] = (await inspectProjects({ checkout, sha: run('rev-parse', 'HEAD') })).apps;
  assert.equal(app.install.command, 'pnpm install --no-frozen-lockfile --ignore-scripts');
});

test('Angular CLI fora da sessão (link para fora) é recusada pelo helper compartilhado', async t => {
  const root = await fixture(t), outside = await fixture(t), app = path.join(root, 'workspace/apps/web');
  await mkdir(path.join(outside, 'cli/bin'), { recursive: true }); await writeFile(path.join(outside, 'cli/bin/ng.js'), '');
  await mkdir(path.join(root, 'workspace/node_modules/@angular'), { recursive: true });
  await mkdir(app, { recursive: true });
  await symlink(path.join(outside, 'cli'), path.join(root, 'workspace/node_modules/@angular/cli'));
  await assert.rejects(angularCliPath(app, root), { code: 'RUNNER_OWNERSHIP_REQUIRED' });
});

test('token de escopo sem barra final ainda casa o host exato', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src', { lock: 'yarn.lock' });
  await userConfig(t, root, '//registry.example:_authToken=BARE-HOST-TOKEN\n//registry.example.com/:_authToken=LONGER-HOST-TOKEN\n');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: await fakeNpm(root) };
  const install = { manager: 'yarn', version: '4.9.2', berry: true, root: '../..', lockfile: 'yarn.lock', members: ['apps/web'] };
  const workspace = await session(root, 'one', base);
  await ensureDependencies(path.join(workspace, 'apps/web'), node, 'https://main.example/', { root, mode: 'web', install, scopes: { '@acme:registry': 'https://registry.example/acme/' } });
  assert.equal((await readCalls(path.join(root, 'calls')))[0].scopeToken, 'BARE-HOST-TOKEN');
});

test('a CLI do Angular fora da sessão, com a pasta de dependências inexistente, é recusada com o erro do produto', async t => {
  const root = await fixture(t), outside = await fixture(t), app = path.join(root, 'workspace/apps/web');
  await mkdir(path.join(outside, 'cli/bin'), { recursive: true }); await writeFile(path.join(outside, 'cli/bin/ng.js'), '');
  await mkdir(path.join(root, 'workspace/node_modules/@angular'), { recursive: true });
  await mkdir(app, { recursive: true });
  await symlink(path.join(outside, 'cli'), path.join(root, 'workspace/node_modules/@angular/cli'));
  const script = `import { angularCliPath } from ${JSON.stringify(new URL('../../../../../../src/contexts/toolchain/infrastructure/web/angular-cli.mjs', import.meta.url).href)};
    try { await angularCliPath(${JSON.stringify(app)}, ${JSON.stringify(root)}); console.log('ok'); } catch (error) { console.log(error.code); }`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, MR_DATA_DIR: path.join(root, 'absent-data-dir') } });
  assert.equal(stdout.trim(), 'RUNNER_OWNERSHIP_REQUIRED');
});

test('a denylist vale para o que um membro referencia por file:', async t => {
  const root = await fixture(t), base = await workspaceTree(root, 'src');
  await mkdir(path.join(base, 'libs/ui/vendor'), { recursive: true });
  await writeFile(path.join(base, 'libs/ui/vendor/package.json'), '{"name":"vendor"}');
  await writeFile(path.join(base, 'libs/ui/vendor/.env'), 'X=1');
  await writeFile(path.join(base, 'libs/ui/package.json'), JSON.stringify({ name: 'ui', dependencies: { vendor: 'file:vendor' } }));
  const install = { manager: 'pnpm', version: '10.34.9', berry: false, root: '../..', lockfile: 'pnpm-lock.yaml', members: ['apps/web', 'libs/ui'] };
  await assert.rejects(dependencyKey(path.join(base, 'apps/web'), '22.0.0', 'https://registry.example/', install), { code: 'PATH_ESCAPE' });
});

test('o ambiente nativo não herda a configuração de npm, yarn e pnpm em nenhuma caixa', t => {
  const names = ['NPM_CONFIG_REGISTRY', 'npm_config_registry', 'YARN_NPM_AUTH_TOKEN', 'yarn_strict_ssl', 'PNPM_HOME', 'pnpm_config_store_dir'];
  for (const name of names) process.env[name] = 'x';
  t.after(() => names.forEach(name => { delete process.env[name]; }));
  const env = nativeEnv({ nodePath: process.execPath });
  for (const name of names) assert.ok(!(name in env), name);
});
