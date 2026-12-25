import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as updates from '../../../../src/contexts/updates/application/updates.mjs';
import { applyUpdate, checkForUpdate, compareVersions, prepareUpdate, readInstall, retargetLockfile, sweepPrevious } from '../../../../src/contexts/updates/application/updates.mjs';
import { bump, releaseNotes } from '../../../../scripts/release/release.mjs';

const env = { ...process.env, GIT_AUTHOR_NAME: 'Dono', GIT_AUTHOR_EMAIL: 'dono@example.invalid', GIT_COMMITTER_NAME: 'Dono', GIT_COMMITTER_EMAIL: 'dono@example.invalid' };
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env, shell: false });

/** Bare remote with tags, a user clone of it, and an installed fake app. */
async function fixture(t) {
  const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-updates-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const remote = path.join(base, 'remote.git'), owner = path.join(base, 'owner'), user = path.join(base, 'user');
  git(base, 'init', '--quiet', '--bare', '-b', 'main', remote);
  git(base, 'init', '--quiet', '-b', 'main', owner);
  const release = (version, notes) => {
    git(owner, 'commit', '--quiet', '--allow-empty', '-m', `feat: ${version}`);
    git(owner, 'tag', '--annotate', '--cleanup=verbatim', '-m', notes, `v${version}`);
  };
  release('0.2.0', 'notas 0.2.0');
  git(owner, 'remote', 'add', 'origin', remote);
  git(owner, 'push', '--quiet', 'origin', 'main', '--tags');
  git(base, 'clone', '--quiet', remote, user);
  const root = path.join(base, 'data'), apps = path.join(base, 'Applications');
  const appPath = path.join(apps, 'Mobile Runner.app');
  await mkdir(appPath, { recursive: true }); await mkdir(root);
  await writeFile(path.join(appPath, 'version'), '0.2.0');
  const install = { sourceDir: user, remoteUrl: remote, updateSource: 'origin', channel: 'stable', installedVersion: '0.2.0', installedAt: new Date().toISOString(), appPath };
  await writeFile(path.join(root, 'install.json'), JSON.stringify(install));
  const push = (version, notes) => { release(version, notes); git(owner, 'push', '--quiet', 'origin', 'main', '--tags'); };
  // Stand-in for npm ci + electron-builder: writes an .app whose content names the tag that was cloned.
  const fakeBuild = async ({ sourceDir, onProgress }) => {
    onProgress({ step: 'dependencies' }); onProgress({ step: 'build' });
    const app = path.join(sourceDir, 'release', 'mac-arm64', 'Mobile Runner.app');
    await mkdir(app, { recursive: true });
    await writeFile(path.join(app, 'version'), git(sourceDir, 'describe', '--tags').trim().slice(1));
    return app;
  };
  return { root, install, appPath, push, fakeBuild };
}

test('compareVersions ordena numericamente e rejeita formatos inválidos', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.2.3', '1.10.0'), -1);
  assert.deepEqual(['0.10.0', '0.2.0', '0.9.1'].sort(compareVersions), ['0.2.0', '0.9.1', '0.10.0']);
  assert.throws(() => compareVersions('v1.0.0', '1.0.0'), { code: 'UPDATE_VERSION_INVALID' });
  assert.throws(() => compareVersions('1.0', '1.0.0'), { code: 'UPDATE_VERSION_INVALID' });
});

test('checkForUpdate acha a maior tag do remoto e traz as notas da tag', async t => {
  const { install, push } = await fixture(t);
  assert.deepEqual(await checkForUpdate({ install }), { current: '0.2.0', latest: '0.2.0', notes: '', available: false });
  push('0.9.0', 'notas 0.9.0');
  push('0.10.0', '## v0.10.0\n\n### Novidades\n- faixa de atualização');
  const result = await checkForUpdate({ install });
  assert.equal(result.latest, '0.10.0');
  assert.equal(result.available, true);
  assert.equal(result.notes, '## v0.10.0\n\n### Novidades\n- faixa de atualização');
  await assert.rejects(checkForUpdate({ install: null }), { code: 'UPDATE_NOT_INSTALLED' });
});

test('checkForUpdate sem acesso ao remoto falha com causa de rede, sem expor credenciais', async t => {
  const { install } = await fixture(t);
  git(install.sourceDir, 'remote', 'set-url', 'origin', 'https://usuario:segredo@127.0.0.1:9/repo.git');
  const error = await checkForUpdate({ install }).catch(caught => caught);
  assert.equal(error.code, 'UPDATE_NETWORK_UNREACHABLE');
  assert.doesNotMatch(JSON.stringify(error.details), /segredo/);
});

test('o download da atualização não tem prazo total: fetch e clone andam só com prazo de inatividade e --progress', async t => {
  const { root, install, push, fakeBuild } = await fixture(t);
  push('0.3.0', 'notas 0.3.0');
  const seen = [];
  await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {}, git: (args, options) => { if (args.includes('--progress')) seen.push(options); return updates.defaultGit(args, options); } });
  assert.equal(seen.length, 2);
  assert.ok(seen.every(options => options.idleMs > 0 && options.timeout === undefined));
});

test('prepare constrói fora da instalação; apply troca o app na hora e a limpeza apaga a versão anterior', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  push('0.3.0', 'notas 0.3.0');
  const steps = [];
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: event => steps.push(event.step) });
  assert.deepEqual(steps, ['download', 'dependencies', 'build', 'ready']);
  assert.equal(preparedApp, path.join(root, 'updates', '0.3.0', 'Mobile Runner.app'));
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.2.0', 'preparar não mexe no app instalado');
  await assert.rejects(stat(path.join(root, 'updates', '0.3.0', 'source')), { code: 'ENOENT' });

  await assert.rejects(applyUpdate({ preparedApp, install, running: true, root }), { code: 'UPDATE_SESSION_RUNNING' });
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.2.0');

  const applied = await applyUpdate({ preparedApp, install, root });
  assert.deepEqual(applied, { installedVersion: '0.3.0', appPath });
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
  const updated = await readInstall(root);
  assert.equal(updated.installedVersion, '0.3.0');
  assert.equal('previousVersion' in updated, false);
  await assert.rejects(stat(path.join(root, 'updates', '0.3.0')), { code: 'ENOENT' });
  const folder = path.dirname(appPath);
  const aside = (await readdir(folder)).filter(name => name !== 'Mobile Runner.app');
  assert.equal(aside.length, 1); assert.match(aside[0], /^\.Mobile Runner\.app\.swap\.discard-\d+$/, 'apply só renomeia a versão antiga ao lado do app: apagar um app inteiro pode levar minutos e a janela espera a resposta');
  assert.equal(await readFile(path.join(folder, aside[0], 'version'), 'utf8'), '0.2.0');
  const swept = await sweepPrevious({ root });
  assert.deepEqual(swept.left, []);
  assert.deepEqual(await readdir(folder), ['Mobile Runner.app'], 'a limpeza do núcleo apaga a versão antiga; nada é guardado');
  assert.deepEqual(await readdir(path.join(root, 'previous')).catch(() => []), []);
  assert.equal('rollback' in updates, false);
});

test('apply conclui mesmo quando a cópia antiga não pode ser apagada', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  const locked = path.join(appPath, 'Contents');
  await mkdir(locked, { recursive: true });
  await writeFile(path.join(locked, 'app.asar'), 'antigo');
  await chmod(locked, 0o500);
  push('0.3.0', 'notas 0.3.0');
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {} });
  await assert.rejects(applyUpdate({ preparedApp: undefined, install, root }), { code: 'UPDATE_NOT_PREPARED' });
  const applied = await applyUpdate({ preparedApp, install, root });
  assert.equal(applied.installedVersion, '0.3.0');
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
  assert.equal((await readInstall(root)).installedVersion, '0.3.0');
  const folder = path.dirname(appPath);
  const leftovers = (await readdir(folder)).filter(name => name.includes('.discard-'));
  assert.equal(leftovers.length, 1, 'a cópia que o sistema não deixa apagar fica como sobra, sem travar a atualização');
  const refused = await sweepPrevious({ root });
  assert.deepEqual(refused.left.map(item => item.name), leftovers, 'o que o sistema recusa volta com o motivo');
  await chmod(path.join(folder, leftovers[0], 'Contents'), 0o700);
  const swept = await sweepPrevious({ root });
  assert.deepEqual(swept.left, []); assert.ok(swept.bytes > 0);
  assert.deepEqual(await readdir(folder), ['Mobile Runner.app']);
});

test('apply conclui com sobra de uma troca interrompida e sem a pasta previous/', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  const stale = path.join(path.dirname(appPath), `.${path.basename(appPath)}.incoming`);
  await mkdir(stale, { recursive: true });
  await writeFile(path.join(stale, 'version'), 'interrompida');
  push('0.3.0', 'notas 0.3.0');
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {} });
  await rm(path.join(root, 'previous'), { recursive: true, force: true });
  await applyUpdate({ preparedApp, install, root });
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
  await sweepPrevious({ root });
  assert.deepEqual(await readdir(path.dirname(appPath)), ['Mobile Runner.app']);
});

test('a limpeza não apaga o app estacionado enquanto a troca acontece', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  push('0.3.0', 'notas 0.3.0');
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {} });
  const removed = [];
  const remove = async target => { removed.push(path.basename(target)); };
  let done = false;
  const applied = applyUpdate({ preparedApp, install, root }).finally(() => { done = true; });
  while (!done) { await sweepPrevious({ root, remove }); await new Promise(resolve => setImmediate(resolve)); }
  await applied;
  assert.deepEqual(removed.filter(name => name.endsWith('.swap')), []);
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
});

test('a limpeza nunca apaga o app estacionado da troca; a próxima atualização o põe de lado e aí ele sai', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  const parked = path.join(path.dirname(appPath), `.${path.basename(appPath)}.swap`);
  await mkdir(parked, { recursive: true });
  await writeFile(path.join(parked, 'version'), 'interrompida');
  const old = new Date(Date.now() - 3600000);
  await utimes(parked, old, old);
  await sweepPrevious({ root, minAgeMs: 60000 });
  assert.equal(await readFile(path.join(parked, 'version'), 'utf8'), 'interrompida');
  push('0.3.0', 'notas 0.3.0');
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {} });
  await applyUpdate({ preparedApp, install, root });
  await sweepPrevious({ root });
  assert.deepEqual(await readdir(path.dirname(appPath)), ['Mobile Runner.app']);
});

test('falha no build mantém a versão atual e informa a causa', async t => {
  const { root, install, appPath, push } = await fixture(t);
  push('0.4.0', 'quebrada');
  const failing = async () => { throw Object.assign(new Error('npm ci'), { code: 'UPDATE_BUILD_FAILED' }); };
  await assert.rejects(prepareUpdate({ install, version: '0.4.0', build: failing, root }), { code: 'UPDATE_BUILD_FAILED' });
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.2.0');
  assert.deepEqual(await readInstall(root), install);
  await assert.rejects(prepareUpdate({ install, version: '9.9.9', build: failing, root }), { code: 'UPDATE_GIT_FAILED' });
  await assert.rejects(applyUpdate({ preparedApp: path.join(root, 'updates', '0.4.0', 'Mobile Runner.app'), install, root }), { code: 'UPDATE_NOT_PREPARED' });
});

test('retargetLockfile troca o registro (inclusive caminho de espelho) e preserva integridade', async t => {
  const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-lock-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const file = path.join(base, 'package-lock.json');
  await writeFile(file, JSON.stringify({ packages: {
    '': { version: '1.0.0' },
    'node_modules/a': { resolved: 'https://mirror.example/repository/npm/a/-/a-1.0.0.tgz', integrity: 'sha512-a' },
    'node_modules/x/node_modules/@s/b': { resolved: 'https://registry.npmjs.org/@s/b/-/b-2.0.0.tgz', integrity: 'sha512-b' },
  } }));
  await retargetLockfile(file, 'https://registry.npmjs.org/');
  const lock = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(lock.packages['node_modules/a'].resolved, 'https://registry.npmjs.org/a/-/a-1.0.0.tgz');
  assert.equal(lock.packages['node_modules/x/node_modules/@s/b'].resolved, 'https://registry.npmjs.org/@s/b/-/b-2.0.0.tgz');
  assert.equal(lock.packages['node_modules/a'].integrity, 'sha512-a');
});

test('release: notas escritas para quem usa, curtas e só em Novidades/Correções; versão patch/minor/major', () => {
  assert.deepEqual(releaseNotes('1.3.0', '### Novidades\n- Atualização sem espera\n\n### Correções\n- Logs abrem na hora\n', '2026-11-13'),
    { notes: '## v1.3.0 — 2026-11-13\n\n### Novidades\n- Atualização sem espera\n\n### Correções\n- Logs abrem na hora\n', problems: [] });
  assert.match(releaseNotes('1.3.0', '### Outros\n- algo').problems.join(), /título "Outros"/);
  assert.match(releaseNotes('1.3.0', `### Correções\n- ${'x'.repeat(200)}`).problems.join(), /mais de 160/);
  assert.match(releaseNotes('1.3.0', 'fix: commit solto').problems.join(), /fora do formato/);
  assert.deepEqual(releaseNotes('1.3.0', '').problems, ['nenhum item']);
  assert.deepEqual([bump('1.2.3'), bump('1.2.3', 'minor'), bump('1.2.3', 'major')], ['1.2.4', '1.3.0', '2.0.0']);
});

test('o instalador troca o app sem guardar a versão anterior', async () => {
  const script = await readFile(new URL('../../../../scripts/install.sh', import.meta.url), 'utf8');
  assert.doesNotMatch(script, /previous|KEEP|voltar/i);
});

test('atualizar para a versão com outro nome interno e outro identificador de app troca o mesmo pacote e não toca em segredos, sessões nem ajustes', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  await writeFile(path.join(appPath, 'Info.plist'), '<string>antigo.mobilerunner</string>');
  const kept = {
    'secrets.bin': Buffer.from('MRV1-cifrado'), 'settings.json': '{"theme":"dark"}', 'catalog.json': '{"projects":[]}',
    'sessions/11111111-1111-4111-8111-111111111111/state.json': '{"owner":"antigo-mobile-runner"}',
    'electron/window-state.json': '{"width":900}', 'electron/Local State': 'chave-do-so',
  };
  for (const [name, bytes] of Object.entries(kept)) { await mkdir(path.dirname(path.join(root, name)), { recursive: true }); await writeFile(path.join(root, name), bytes); }
  push('0.3.0', 'notas 0.3.0');
  const builder = async options => {
    const app = await fakeBuild(options);
    await writeFile(path.join(app, 'Info.plist'), '<string>app.mobilerunner</string>');
    return app;
  };
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: builder, root, onProgress: () => {} });
  await applyUpdate({ preparedApp, install, root });
  assert.equal(await readFile(path.join(appPath, 'Info.plist'), 'utf8'), '<string>app.mobilerunner</string>');
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
  await sweepPrevious({ root });
  assert.deepEqual(await readdir(path.dirname(appPath)), ['Mobile Runner.app'], 'um só app instalado, sem duplicata');
  for (const [name, bytes] of Object.entries(kept)) assert.deepEqual(await readFile(path.join(root, name)), Buffer.from(bytes), name);
});

test('a atualização segue o repositório do produto, venha de onde vier o clone; um espelho pode ser nomeado na instalação', async () => {
  const { UPDATE_SOURCE } = await import('../../../../src/contexts/updates/infrastructure/updates.constants.mjs');
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(new URL('../../../../package.json', import.meta.url), 'utf8'));
  assert.equal(UPDATE_SOURCE, pkg.repository.url);
  assert.match(UPDATE_SOURCE, /^https:\/\//);
  const calls = [];
  const git = async args => { calls.push(args); return ''; };
  await checkForUpdate({ install: { sourceDir: '/x', installedVersion: '0.1.0' }, git });
  await checkForUpdate({ install: { sourceDir: '/x', installedVersion: '0.1.0', updateSource: 'espelho' }, git });
  assert.deepEqual(calls.map(args => args[args.indexOf('--refs') + 1]), [UPDATE_SOURCE, 'espelho']);
});

test('pedir a troca duas vezes ao mesmo tempo faz uma troca só, e as duas recebem o mesmo resultado', async t => {
  const { root, install, appPath, push, fakeBuild } = await fixture(t);
  push('0.3.0', 'notas 0.3.0');
  const { preparedApp } = await prepareUpdate({ install, version: '0.3.0', build: fakeBuild, root, onProgress: () => {} });
  const results = await Promise.all([applyUpdate({ preparedApp, install, root }), applyUpdate({ preparedApp, install, root })]);
  assert.deepEqual(results, [{ installedVersion: '0.3.0', appPath }, { installedVersion: '0.3.0', appPath }]);
  assert.equal(await readFile(path.join(appPath, 'version'), 'utf8'), '0.3.0');
});
