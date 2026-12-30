import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, readdir, symlink, link, rm, realpath, access } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { dependencyKey } from '../../../../../../src/contexts/source/infrastructure/dependencies/key/dependency-key.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../../../src/shared/files/locks/toolchain-locks.mjs';
import { ensureDependencies } from '../../../../../../src/contexts/source/infrastructure/dependencies/cache/deps-cache.mjs';
import { installerFailure } from '../../../../../../src/contexts/source/infrastructure/dependencies/install/run-installer.mjs';
import { resolveBinary } from '../../../../../../src/shared/process/execution/binary/resolve-binary.mjs';

test('cache instala sem scripts, remove npmrc, reutiliza e isola cópia nativa', async t => {
  const root = await fixture(t), script = path.join(root, 'fake-npm.cjs'), calls = path.join(root, 'calls');
  await writeFile(script, `const fs=require('node:fs');if(!process.argv.includes('--ignore-scripts')||process.env.HUSKY!=='0')process.exit(2);fs.appendFileSync(${JSON.stringify(calls)},'x');fs.mkdirSync('node_modules/fake',{recursive:true});fs.writeFileSync('node_modules/fake/index.js','original');`);
  const workspaces = [];
  for (const name of ['web1', 'web2', 'native']) {
    const workspace = path.join(root, name); await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{"name":"fixture"}'); workspaces.push(workspace);
  }
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  const options = { root, mode: 'web', token: 'SENTINEL-1234567890' };
  const first = await ensureDependencies(workspaces[0], node, 'https://registry.example/', options);
  const second = await ensureDependencies(workspaces[1], node, 'https://registry.example/', options);
  const native = await ensureDependencies(workspaces[2], node, 'https://registry.example/', { ...options, mode: 'native' });
  assert.equal(first.key, second.key); assert.equal(first.key, native.key); assert(first.lockfileAbsent);
  assert.equal(await readFile(calls, 'utf8'), 'x');
  await writeFile(path.join(native.nodeModulesPath, 'fake/index.js'), 'changed');
  assert.equal(await readFile(path.join(root, 'deps', first.key, 'node_modules/fake/index.js'), 'utf8'), 'original');
  assert(!(await readdir(path.join(root, 'deps', first.key))).includes('.npmrc'));
});

test('app sem dependências, em que o npm não cria node_modules, instala e reaproveita a cópia guardada', async t => {
  const root = await fixture(t), script = path.join(root, 'npm.cjs'), calls = path.join(root, 'calls');
  await writeFile(script, `require('node:fs').appendFileSync(${JSON.stringify(calls)},'x');`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  for (const mode of ['web', 'native']) {
    const workspace = path.join(root, mode); await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{"name":"sem-dependencias"}');
    const { nodeModulesPath } = await ensureDependencies(workspace, node, 'https://registry.example/', { root, mode });
    assert.deepEqual(await readdir(nodeModulesPath), []);
  }
  assert.equal(await readFile(calls, 'utf8'), 'x');
});

test('app com dependências, em que a instalação não deixa node_modules, falha e não fica guardado como pronto', async t => {
  const root = await fixture(t), script = path.join(root, 'npm.cjs');
  await writeFile(script, '');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  for (const [name, declared] of Object.entries({ app: { devDependencies: { lib: '1.0.0' } }, membro: { workspaces: ['pacotes/*'] } })) {
    const workspace = path.join(root, name); await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name, ...declared }));
    await assert.rejects(ensureDependencies(workspace, node, 'https://registry.example/', { root, mode: 'web' }), { code: 'ENOENT' });
    assert.deepEqual(await readdir(path.join(root, 'deps')), []);
  }
});

test('falha de instalação apaga configuração temporária e não deixa cache completo', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'); await mkdir(workspace);
  await writeFile(path.join(workspace, 'package.json'), '{}');
  // npm echoes credentials in some failures; the diagnostic log must still never hold the token.
  const script = path.join(root, 'fail.cjs'); await writeFile(script, 'console.error("npm error code E401 _authToken=SENTINEL-1234567890"); process.exit(1)');
  const failure = await ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web', token: 'SENTINEL-1234567890' }).catch(error => error);
  assert.equal(failure.code, 'REGISTRY_AUTH_MISSING');
  assert.deepEqual(await readdir(path.join(root, 'deps')), []);
  assert.match(failure.details.output.join('\n'), /E401/); assert.doesNotMatch(JSON.stringify(failure.details), /SENTINEL-1234567890/);
});

test('npmrc da sessão leva as opções de instalação do .npmrc do projeto e só elas', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'), seen = path.join(root, 'seen'); await mkdir(workspace);
  await writeFile(path.join(workspace, 'package.json'), '{}');
  const userNpmrc = process.env.NPM_CONFIG_USERCONFIG;
  process.env.NPM_CONFIG_USERCONFIG = path.join(root, 'user-npmrc');
  t.after(() => { if (userNpmrc === undefined) delete process.env.NPM_CONFIG_USERCONFIG; else process.env.NPM_CONFIG_USERCONFIG = userNpmrc; });
  const script = path.join(root, 'npm.cjs');
  await writeFile(script, `const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(seen)},fs.readFileSync('.npmrc','utf8'));fs.mkdirSync('node_modules',{recursive:true});`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  await writeFile(path.join(workspace, '.npmrc'), 'legacy-peer-deps\r\nengine-strict=true\r\nregistry=https://project.example/\r\n//project.example/:_authToken=PROJECT-TOKEN\r\nstrict-ssl=false\r\n');
  const withNpmrc = await ensureDependencies(workspace, node, 'https://registry.example/', { root, mode: 'web' });
  const written = await readFile(seen, 'utf8');
  assert.match(written, /^legacy-peer-deps=true$/m); assert.match(written, /^engine-strict=true$/m);
  assert.match(written, /^registry=https:\/\/registry\.example\/$/m);
  assert.doesNotMatch(written, /project\.example|PROJECT-TOKEN|strict-ssl=false/);
  await rm(path.join(workspace, 'node_modules'), { recursive: true, force: true }); await rm(path.join(workspace, '.npmrc'));
  const without = await ensureDependencies(workspace, node, 'https://registry.example/', { root, mode: 'web' });
  assert.notEqual(without.key, withNpmrc.key);
  assert.doesNotMatch(await readFile(seen, 'utf8'), /legacy-peer-deps|engine-strict/);
});

test('falha do npm entrega as linhas de erro e a causa, sem avisos nem ponteiros para arquivos internos', () => {
  const failure = installerFailure(['npm warn ERESOLVE overriding peer dependency', 'npm error code ERESOLVE', 'npm error ERESOLVE could not resolve', 'npm error',
    'npm error Could not resolve dependency:', 'npm error peer lib-a@"^1.0.0" from lib-b@2.0.0', 'npm error', 'npm error For a full report see:',
    'npm error /cache/_logs/report.txt', 'npm error A complete log of this run can be found in: /cache/_logs/debug.log'].join('\n'));
  assert.equal(failure.cause, 'ERESOLVE could not resolve');
  assert.deepEqual(failure.output, ['code ERESOLVE', 'ERESOLVE could not resolve', '', 'Could not resolve dependency:', 'peer lib-a@"^1.0.0" from lib-b@2.0.0']);
});

test('cancelar instalação encerra npm e remove credencial e cache temporário', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'); await mkdir(workspace);
  await writeFile(path.join(workspace, 'package.json'), '{}');
  const script = path.join(root, 'wait.cjs'), started = path.join(root, 'started');
  await writeFile(script, `require('node:fs').writeFileSync(${JSON.stringify(started)},'yes');setInterval(()=>{},1000)`);
  const controller = new AbortController();
  const install = ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web', token: 'SENTINEL-1234567890', signal: controller.signal });
  t.after(() => controller.abort());
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    ready = await access(started).then(() => true, () => false);
    if (!ready) await delay(50);
  }
  assert.ok(ready, 'npm fixture did not start');
  controller.abort();
  await assert.rejects(install, { name: 'AbortError' });
  assert.deepEqual(await readdir(path.join(root, 'deps')), []);
});

test('trava deixada por processo que caiu não trava toda instalação; cancelar encerra também o que o npm abriu', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'); await mkdir(workspace); await mkdir(path.join(root, 'deps'));
  await writeFile(path.join(workspace, 'package.json'), '{}');
  await writeFile(path.join(root, 'deps', '.lock'), '999999');
  const script = path.join(root, 'wait.cjs'), grandchild = path.join(root, 'grandchild');
  await writeFile(script, `const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)', ${JSON.stringify(grandchild)}], { stdio: 'ignore' });
setInterval(() => {}, 1000)`);
  const controller = new AbortController();
  const install = ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web', token: 'SENTINEL-1234567890', signal: controller.signal });
  t.after(() => controller.abort());
  let pid = 0;
  for (let i = 0; i < 100 && !pid; i++) { pid = Number(await readFile(grandchild, 'utf8').catch(() => 0)); if (!pid) await delay(50); }
  assert.ok(pid, 'o npm não abriu o processo filho');
  controller.abort();
  await assert.rejects(install, { name: 'AbortError' });
  let alive = true;
  for (let i = 0; i < 100 && alive; i++) { try { process.kill(pid, 0); await delay(50); } catch { alive = false; } }
  assert.equal(alive, false, 'o processo aberto pelo npm continuou rodando');
});

test('cancelamento na fila não espera outra instalação nem interrompe seu processo', async t => {
  const root = await fixture(t), workspaces = [path.join(root, 'one'), path.join(root, 'two')];
  for (const workspace of workspaces) { await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{}'); }
  const script = path.join(root, 'wait.cjs'), started = path.join(root, 'started');
  await writeFile(script, `require('node:fs').writeFileSync(${JSON.stringify(started)},'yes');setInterval(()=>{},1000)`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  const firstController = new AbortController(), secondController = new AbortController();
  t.after(() => { firstController.abort(); secondController.abort(); });
  let firstFinished = false;
  const first = ensureDependencies(workspaces[0], node, 'https://registry.example/', { root, mode: 'web', signal: firstController.signal });
  first.then(() => { firstFinished = true; }, () => { firstFinished = true; });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    ready = await access(started).then(() => true, () => false);
    if (!ready) await delay(50);
  }
  assert.ok(ready, 'first npm fixture did not start');
  const second = ensureDependencies(workspaces[1], node, 'https://registry.example/', { root, mode: 'web', signal: secondController.signal });
  await delay(100);
  secondController.abort();
  await Promise.race([assert.rejects(second, { name: 'AbortError' }), delay(2000).then(() => { throw new Error('cancelamento ficou preso na fila'); })]);
  assert.equal(firstFinished, false);
  firstController.abort();
  await assert.rejects(first, { name: 'AbortError' });
});

test('mudança de package durante instalação invalida o plano antes do link', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'); await mkdir(workspace);
  const packageFile = path.join(workspace, 'package.json'); await writeFile(packageFile, '{}');
  const script = path.join(root, 'change.cjs');
  await writeFile(script, `const fs=require('node:fs');fs.mkdirSync('node_modules',{recursive:true});fs.writeFileSync(${JSON.stringify(packageFile)},'{"dependencies":{"injetada":"1.0.0"}}');`);
  await assert.rejects(ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web' }), { code: 'PREFLIGHT_STALE' });
  await assert.rejects(readFile(path.join(workspace, 'node_modules/fake')), { code: 'ENOENT' });
});

test('dependência file: é copiada antes do npm, isolada e invalidada por alteração no conteúdo', async t => {
  const root = await fixture(t);
  const script = path.join(root, 'local-npm.cjs');
  const calls = path.join(root, 'calls');
  await writeFile(script, `const fs=require('node:fs');const path=require('node:path');const local=path.join('__mocks__','@idwall');if(!['sdk v1','sdk v2'].includes(fs.readFileSync(path.join(local,'index.js'),'utf8')) || !fs.existsSync(path.join(local,'package.json')))process.exit(2);fs.appendFileSync(${JSON.stringify(calls)},'x');fs.mkdirSync('node_modules/@idwall/sdk-capacitor',{recursive:true});fs.copyFileSync(path.join(local,'index.js'),'node_modules/@idwall/sdk-capacitor/index.js');`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  const setup = async name => {
    const workspace = path.join(root, name);
    const local = path.join(workspace, '__mocks__/@idwall');
    await mkdir(local, { recursive: true });
    await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ dependencies: { '@idwall/sdk-capacitor': 'file:__mocks__/@idwall' } }));
    await writeFile(path.join(local, 'package.json'), JSON.stringify({ name: '@idwall/sdk-capacitor', version: '1.0.0' }));
    await writeFile(path.join(local, 'index.js'), 'sdk v1');
    return { workspace, local };
  };
  const first = await setup('first');
  const second = await setup('second');
  const installed = await ensureDependencies(first.workspace, node, 'https://registry.example/', { root, mode: 'web' });
  const reused = await ensureDependencies(second.workspace, node, 'https://registry.example/', { root, mode: 'web' });
  assert.equal(installed.key, reused.key);
  assert.equal(await readFile(calls, 'utf8'), 'x');
  assert.equal(await readFile(path.join(root, 'deps', installed.key, '__mocks__/@idwall/index.js'), 'utf8'), 'sdk v1');
  assert.equal(await readFile(path.join(reused.nodeModulesPath, '@idwall/sdk-capacitor/index.js'), 'utf8'), 'sdk v1');
  await writeFile(path.join(second.local, 'index.js'), 'sdk v2');
  const third = await setup('third');
  await writeFile(path.join(third.local, 'index.js'), 'sdk v2');
  const updated = await ensureDependencies(third.workspace, node, 'https://registry.example/', { root, mode: 'web' });
  assert.notEqual(installed.key, updated.key);
  assert.equal(await readFile(calls, 'utf8'), 'xx');
  assert.equal(await readFile(path.join(root, 'deps', installed.key, '__mocks__/@idwall/index.js'), 'utf8'), 'sdk v1');
  assert.equal(await readFile(path.join(updated.nodeModulesPath, '@idwall/sdk-capacitor/index.js'), 'utf8'), 'sdk v2');
});

test('alteração concorrente em file: falha antes de criar o link', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace');
  const local = path.join(workspace, 'mock');
  await mkdir(local, { recursive: true });
  await writeFile(path.join(workspace, 'package.json'), '{"dependencies":{"mock":"file:mock"}}');
  const localFile = path.join(local, 'index.js'); await writeFile(localFile, 'before');
  const script = path.join(root, 'change-local.cjs');
  await writeFile(script, `const fs=require('node:fs');fs.mkdirSync('node_modules',{recursive:true});fs.writeFileSync(${JSON.stringify(localFile)},'after');`);
  await assert.rejects(ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web' }), { code: 'PREFLIGHT_STALE' });
  assert(!(await readdir(workspace)).includes('node_modules'));
});

test('npm não pode modificar o snapshot local durante a instalação', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace');
  const local = path.join(workspace, 'mock');
  await mkdir(local, { recursive: true });
  await writeFile(path.join(workspace, 'package.json'), '{"dependencies":{"mock":"file:mock"}}');
  await writeFile(path.join(local, 'index.js'), 'before');
  const script = path.join(root, 'mutate-cache.cjs');
  await writeFile(script, "const fs=require('node:fs');fs.mkdirSync('node_modules',{recursive:true});fs.writeFileSync('mock/index.js','after');");
  await assert.rejects(ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web' }), { code: 'PREFLIGHT_STALE' });
  assert(!(await readdir(workspace)).includes('node_modules'));
});

test('file: com symlink, hardlink ou arquivo secreto falha fechado', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace');
  const local = path.join(workspace, 'mock');
  await mkdir(local, { recursive: true });
  const manifest = path.join(workspace, 'package.json');
  await writeFile(manifest, '{"dependencies":{"mock":"file:mock"}}');
  const external = path.join(root, 'outside'); await writeFile(external, 'sensitive');
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: path.join(root, 'unused-npm.js') };
  const attempt = () => ensureDependencies(workspace, node, 'https://registry.example/', { root, mode: 'web' });
  await symlink(external, path.join(local, 'escaped'));
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, 'escaped'));
  await link(external, path.join(local, 'hardlinked'));
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, 'hardlinked'));
  await writeFile(path.join(local, '.env.local'), 'sensitive');
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, '.env.local'));
  await writeFile(path.join(local, 'service-account.json'), 'sensitive');
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, 'service-account.json'));
  await writeFile(path.join(local, 'package.json'), '{"dependencies":{"escape":"file:../../../../outside"}}');
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  await rm(path.join(local, 'package.json'));
  await writeFile(manifest, '{"dependencies":{"mock":"file:../outside"}}');
  await assert.rejects(attempt(), { code: 'PATH_ESCAPE' });
  assert(!(await readdir(workspace)).includes('node_modules'));
});

test('npm instalado resolve file: local sem rede', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace');
  const local = path.join(workspace, '__mocks__/@idwall');
  await mkdir(local, { recursive: true });
  await writeFile(path.join(workspace, 'package.json'), '{"name":"offline-host","version":"1.0.0","dependencies":{"@idwall/sdk-capacitor":"file:__mocks__/@idwall"}}');
  await writeFile(path.join(local, 'package.json'), '{"name":"@idwall/sdk-capacitor","version":"1.0.0","main":"index.js"}');
  await writeFile(path.join(local, 'index.js'), 'module.exports = 42;');
  const npmCli = process.env.npm_execpath ?? (process.platform === 'win32'
    ? path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
    : await realpath(await resolveBinary('npm')));
  const offlineCli = path.join(root, 'offline-npm.cjs');
  await writeFile(offlineCli, `process.argv.push('--offline');require(${JSON.stringify(npmCli)});`);
  const installed = await ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: offlineCli }, 'https://registry.example/', { root, mode: 'web' });
  assert.equal(await readFile(path.join(installed.nodeModulesPath, '@idwall/sdk-capacitor/index.js'), 'utf8'), 'module.exports = 42;');
});

test('cache de pacotes corrompido é apagado e a instalação repetida uma vez', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'), script = path.join(root, 'flaky.cjs'), seen = path.join(root, 'seen');
  await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{}');
  await mkdir(path.join(root, 'yarn-cache'), { recursive: true }); await writeFile(path.join(root, 'yarn-cache/keep'), 'x');
  await writeFile(script, `const fs=require('node:fs');
if(!fs.existsSync(${JSON.stringify(seen)})){fs.writeFileSync(${JSON.stringify(seen)},process.env.npm_config_cache);fs.writeFileSync(require('node:path').join(process.env.npm_config_cache,'stale'),'x');console.error('npm error code EINTEGRITY\\nnpm error sha512-AAAA integrity checksum failed when using sha512: wanted sha512-AAAA but got sha512-BBBB. (1024 bytes)');process.exit(1)}
if(fs.existsSync(require('node:path').join(process.env.npm_config_cache,'stale')))process.exit(3);
fs.mkdirSync('node_modules/fake',{recursive:true});`);
  const result = await ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web', token: 'SENTINEL-1234567890' });
  assert.ok(result.key);
  assert.equal(await readFile(seen, 'utf8'), path.join(root, 'npm-cache'));
  assert.equal(await readFile(path.join(root, 'yarn-cache/keep'), 'utf8'), 'x');
});

const corruptCacheCases = [
  { name: 'yarn clássico', install: { manager: 'yarn', version: '1.22.22', berry: false }, pkg: 'yarn', caches: ['yarn-cache'], variables: ['YARN_CACHE_FOLDER'],
    message: 'error Integrity check failed for "left-pad" (computed integrity doesn\'t match our records)' },
  { name: 'yarn Berry', install: { manager: 'yarn', version: '4.9.2', berry: true }, pkg: '@yarnpkg/cli-dist', caches: ['yarn-berry'], variables: ['YARN_GLOBAL_FOLDER'],
    message: '➤ YN0018: │ left-pad@npm:1.3.0: The remote archive doesn\'t match the expected checksum' },
  { name: 'pnpm', install: { manager: 'pnpm', version: '10.34.9', berry: false }, pkg: 'pnpm', caches: ['pnpm-store', 'pnpm-cache'], variables: ['npm_config_store_dir', 'npm_config_cache_dir'],
    message: 'ERR_PNPM_TARBALL_INTEGRITY Got unexpected checksum for "https://registry.example/left-pad.tgz"' },
];

for (const { name, install, pkg, caches, variables, message } of corruptCacheCases) {
  test(`cache corrompido de ${name} é apagado e a instalação repetida uma vez`, async t => {
    const root = await fixture(t), workspace = path.join(root, 'workspace'), seen = path.join(root, 'seen');
    await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{}');
    const bin = path.join(root, 'runtimes/package-managers', `${install.manager}@${install.version}`);
    await mkdir(path.join(bin, 'node_modules', pkg), { recursive: true });
    await writeFile(path.join(bin, 'node_modules', pkg, 'package.json'), JSON.stringify({ name: pkg, bin: { [install.manager]: 'cli.js' } }));
    await writeFile(path.join(bin, '.complete'), '');
    await writeFile(path.join(bin, 'node_modules', pkg, 'cli.js'), `const fs=require('node:fs'),path=require('node:path');
const dirs=${JSON.stringify(variables)}.map(name=>process.env[name]);
if(!fs.existsSync(${JSON.stringify(seen)})){fs.writeFileSync(${JSON.stringify(seen)},dirs.join('\\n'));for(const dir of dirs){fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'stale'),'x')}console.error(${JSON.stringify(message)});process.exit(1)}
if(dirs.some(dir=>fs.existsSync(path.join(dir,'stale'))))process.exit(3);
fs.mkdirSync('node_modules/fake',{recursive:true});`);
    await mkdir(path.join(root, 'npm-cache'), { recursive: true }); await writeFile(path.join(root, 'npm-cache/keep'), 'x');
    const result = await ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: path.join(root, 'unused.cjs') },
      'https://registry.example/', { root, mode: 'web', install });
    assert.ok(result.key);
    assert.equal(await readFile(seen, 'utf8'), caches.map(cache => path.join(root, cache)).join('\n'));
    assert.equal(await readFile(path.join(root, 'npm-cache/keep'), 'utf8'), 'x');
  });
}

test('cache corrompido que persiste depois da nova tentativa falha com a causa própria', async t => {
  const root = await fixture(t), workspace = path.join(root, 'workspace'), script = path.join(root, 'broken.cjs');
  await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), '{}');
  await writeFile(script, "console.error('npm error code EINTEGRITY');process.exit(1)");
  await assert.rejects(ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web' }), { code: 'DEPENDENCY_CACHE_CORRUPT' });
});

test('dependência local fora do projeto: a causa diz qual pacote e qual caminho', async t => {
  const dir = await fixture(t);
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { 'lib-x': 'file:../../lib-x-1.0.0.tgz' } }));
  await assert.rejects(dependencyKey(dir, '20', 'https://registry.example/'), error => error.code === 'PATH_ESCAPE' && /lib-x aponta para file:\.\.\/\.\.\/lib-x-1\.0\.0\.tgz, fora da pasta do projeto/.test(error.details.cause));
});

async function localLibraries(t) {
  const root = await fixture(t), project = path.join(root, 'project'), copy = path.join(root, 'copy');
  for (const dir of [project, copy]) await mkdir(dir);
  const write = (name, text) => Promise.all([project, copy].map(dir => writeFile(path.join(dir, name), text)));
  const key = (local, from = project) => dependencyKey(copy, '20', 'https://registry.example/', {}, undefined, local === false ? undefined : { from }).then(item => item.key);
  return { root, project, copy, write, key };
}

test('Desenvolver: file: para um pacote .tgz fora do projeto entra na chave e muda com os bytes', async t => {
  const { root, write, key } = await localLibraries(t);
  await write('package.json', JSON.stringify({ name: 'app', dependencies: { 'lib-x': 'file:../lib-x-1.0.0-test.tgz' } }));
  await writeFile(path.join(root, 'lib-x-1.0.0-test.tgz'), 'one');
  const first = await key();
  assert.equal(await key(), first);
  await writeFile(path.join(root, 'lib-x-1.0.0-test.tgz'), 'two');
  assert.notEqual(await key(), first);
  await assert.rejects(key(false), error => error.code === 'PATH_ESCAPE' && /fora da pasta do projeto/.test(error.details.cause));
});

test('Desenvolver: pasta fora do projeto com package.json vale; sem package.json ou sem o alvo, a causa diz qual e onde', async t => {
  const { root, write, key } = await localLibraries(t);
  await write('package.json', JSON.stringify({ name: 'app', dependencies: { 'lib-y': 'file:../lib-y' } }));
  await assert.rejects(key(), error => error.code === 'PATH_ESCAPE' && /lib-y aponta para file:\.\.\/lib-y, que não existe neste computador/.test(error.details.cause));
  await mkdir(path.join(root, 'lib-y/node_modules'), { recursive: true });
  await assert.rejects(key(), error => error.code === 'PATH_ESCAPE' && /que não é um pacote/.test(error.details.cause));
  await writeFile(path.join(root, 'lib-y/package.json'), '{"name":"lib-y","version":"1.0.0"}');
  await writeFile(path.join(root, 'lib-y/node_modules/ignored.js'), 'x');
  const first = await key();
  await writeFile(path.join(root, 'lib-y/index.js'), 'changed');
  assert.notEqual(await key(), first);
  const second = await key();
  await writeFile(path.join(root, 'lib-y/.env'), 'SECRET=1');
  assert.equal(await key(), second);
});

test('Desenvolver: pacote com nome de segredo é recusado', async t => {
  const { root, write, key } = await localLibraries(t);
  await write('package.json', JSON.stringify({ name: 'app', dependencies: { 'lib-z': 'file:../credentials-1.0.0.tgz' } }));
  await writeFile(path.join(root, 'credentials-1.0.0.tgz'), 'x');
  await assert.rejects(key(), error => error.code === 'PATH_ESCAPE' && /que não é um pacote/.test(error.details.cause));
});

test('Desenvolver: o pacote de fora é instalado sem rede a partir da cópia da sessão, sem tocar nos arquivos da pessoa', async t => {
  const root = await fixture(t), project = path.join(root, 'project'), workspace = path.join(root, 'workspace'), library = path.join(root, 'lib-x');
  for (const dir of [project, workspace, library]) await mkdir(dir);
  await writeFile(path.join(library, 'package.json'), '{"name":"lib-x","version":"1.0.0","main":"index.js"}');
  await writeFile(path.join(library, 'index.js'), 'module.exports = 7;');
  const npmCli = process.env.npm_execpath ?? (process.platform === 'win32'
    ? path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
    : await realpath(await resolveBinary('npm')));
  const offlineCli = path.join(root, 'offline-npm.cjs');
  await writeFile(offlineCli, `process.argv.push('--offline');require(${JSON.stringify(npmCli)});`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: offlineCli };
  const packed = execFileSync(process.execPath, [npmCli, 'pack', library, '--pack-destination', root], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop();
  const manifest = JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { 'lib-x': `file:../${packed}`, 'lib-dir': 'file:../lib-x' } });
  await Promise.all([project, workspace].map(dir => writeFile(path.join(dir, 'package.json'), manifest)));
  const installed = await ensureDependencies(workspace, node, 'https://registry.example/', { root, mode: 'web', localPackages: { from: project } });
  assert.equal(await readFile(path.join(installed.nodeModulesPath, 'lib-x/index.js'), 'utf8'), 'module.exports = 7;');
  assert.equal(await readFile(path.join(workspace, 'package.json'), 'utf8'), manifest);
  assert.equal(await readFile(path.join(project, 'package.json'), 'utf8'), manifest);
  assert.equal(installed.key, (await dependencyKey(workspace, node.version, 'https://registry.example/', {}, undefined, { from: project })).key);
});

test('dependências já instaladas são ligadas sem esperar a instalação de outra sessão', async t => {
  const root = await fixture(t), script = path.join(root, 'fake.cjs'), started = path.join(root, 'started');
  await writeFile(script, `const fs=require('node:fs');if(fs.readFileSync('package.json','utf8').includes('lento')){fs.writeFileSync(${JSON.stringify(started)},'yes');setInterval(()=>{},1000)}else fs.mkdirSync('node_modules/x',{recursive:true});`);
  const node = { version: process.versions.node, nodePath: process.execPath, npmCliPath: script };
  const project = async (folder, name) => { const workspace = path.join(root, folder); await mkdir(workspace); await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: 'app', dependencies: { [name]: '1.0.0' } })); return workspace; };
  await ensureDependencies(await project('um', 'pronto'), node, 'https://registry.example/', { root, mode: 'web' });
  const controller = new AbortController();
  t.after(() => controller.abort());
  const slow = ensureDependencies(await project('lento', 'lento'), node, 'https://registry.example/', { root, mode: 'web', signal: controller.signal });
  while (!await access(started).then(() => true, () => false)) await delay(50);
  const reused = await Promise.race([ensureDependencies(await project('dois', 'pronto'), node, 'https://registry.example/', { root, mode: 'web' }), delay(5000, null, { ref: false })]);
  assert.ok(reused, 'o reaproveitamento esperou a instalação da outra sessão');
  await access(path.join(root, 'deps/.lock'));
  controller.abort();
  await assert.rejects(slow, { name: 'AbortError' });
  await assert.rejects(access(path.join(root, 'deps/.lock')), { code: 'ENOENT' });
});

test('sessão que começa durante a limpeza das dependências espera a vez, em vez de falhar como ocupada', async t => {
  const root = await fixture(t), script = path.join(root, 'fake.cjs'), workspace = path.join(root, 'app'), lock = path.join(root, 'deps/.lock');
  await writeFile(script, `require('node:fs').mkdirSync('node_modules')`);
  await mkdir(workspace); await mkdir(path.dirname(lock)); await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: 'app' }));
  const handle = await takeToolchainLock(lock);
  setTimeout(() => { void releaseToolchainLock(handle, lock); }, 300);
  await ensureDependencies(workspace, { version: process.versions.node, nodePath: process.execPath, npmCliPath: script }, 'https://registry.example/', { root, mode: 'web' });
});
