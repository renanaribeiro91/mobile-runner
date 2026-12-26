import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { appVersionOf, codeLabel, installCodeParts, kindLabel, kindLabels, sessionCode, sessionCodeParts } from '../../../../../src/contexts/projects/domain/version/version-label.mjs';
import { shownVersionOf } from '../../../../../src/contexts/sessions/application/plan/code/revision-facts.mjs';
import { readPackageText } from '../../../../../src/contexts/projects/application/contract/reading/revision-files.mjs';
import { labelOf, versionNameOf } from '../../../../../src/contexts/build/infrastructure/native/capacitor/package-info.mjs';
import { fixture } from '../../../../support/core/helpers.mjs';

test('a versão do package.json só aparece quando diz algo: ausente, inválida e 0.0.0 do Angular somem', () => {
  assert.equal(appVersionOf('{"version":"1.4.2"}'), '1.4.2');
  assert.equal(appVersionOf('{"version":"2.0.0-rc.1"}'), '2.0.0-rc.1');
  for (const text of ['{}', '{"version":""}', '{"version":"abc"}', '{"version":"0.0.0"}', '{"version":12}', 'não é json', null, undefined]) assert.equal(appVersionOf(text), undefined, String(text));
  assert.equal(appVersionOf('{"version":"0.0.1"}'), '0.0.1');
});

test('o formato é um só: branch · v1.4.2, e no modo local branch · local · v1.4.2; sem versão, nada a mais', () => {
  assert.equal(codeLabel({ ref: 'develop', version: '1.4.2' }), 'develop · v1.4.2');
  assert.equal(codeLabel({ ref: 'develop', local: true, version: '1.4.2' }), 'develop · local · v1.4.2');
  assert.equal(codeLabel({ ref: 'develop' }), 'develop');
  assert.equal(codeLabel({ ref: 'develop', local: true }), 'develop · local');
});

test('o código da sessão é um só para a tela e o MCP: branch, local quando é a pasta, versão e commit; sem branch não diz nada', () => {
  assert.equal(sessionCode({ sourceMode: 'ref', ref: 'develop', appVersion: '1.4.2', commitSha: 'a1b2c3d4e5' }), 'develop · v1.4.2 · a1b2c3d');
  assert.equal(sessionCode({ sourceMode: 'local', commit: { branch: 'develop' }, appVersion: '1.4.2', commitSha: 'a1b2c3d4e5' }), 'develop · local · v1.4.2 · a1b2c3d');
  assert.equal(sessionCode({ commit: { branch: 'develop' } }), 'develop · local', 'mesmo sem Live Reload');
  assert.equal(sessionCode({ sourceMode: 'ref', ref: 'develop' }), 'develop');
  assert.equal(sessionCode({ sourceMode: 'local' }), '');
});

test('a versão do commit é lida uma vez: a segunda leitura do mesmo commit não chama o Git, e o modo local lê o arquivo do disco', async t => {
  const root = await fixture(t);
  const repo = path.join(root, 'repo');
  await mkdir(path.join(repo, 'app'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' } });
  git('init', '-b', 'main');
  await writeFile(path.join(repo, 'app', 'package.json'), '{"version":"1.4.2"}');
  git('add', '.'); git('commit', '-m', 'um');
  const sha = git('rev-parse', 'HEAD').toString().trim();
  assert.equal(appVersionOf(await readPackageText(repo, { mode: 'ref', sha }, 'app')), '1.4.2');
  await rm(path.join(repo, '.git'), { recursive: true, force: true });
  assert.equal(appVersionOf(await readPackageText(repo, { mode: 'ref', sha }, 'app')), '1.4.2');
  await writeFile(path.join(repo, 'app', 'package.json'), '{"version":"1.5.0"}');
  assert.equal(appVersionOf(await readPackageText(repo, { mode: 'local' }, 'app')), '1.5.0');
});

test('o plano mostra a versão pela mesma regra do início: o modo local lê o arquivo do disco, a Branch lê o commit', async t => {
  const root = await fixture(t);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' } });
  git('init', '-b', 'main');
  await writeFile(path.join(root, 'package.json'), '{"version":"1.0.0"}');
  git('add', '.'); git('commit', '-m', 'um');
  const sha = git('rev-parse', 'HEAD').toString().trim();
  await writeFile(path.join(root, 'package.json'), '{"version":"1.1.0"}');
  assert.deepEqual(await shownVersionOf(root, { mode: 'local', sha }), { appVersion: '1.1.0' });
  assert.deepEqual(await shownVersionOf(root, { mode: 'ref', sha }), { appVersion: '1.0.0' });
  await writeFile(path.join(root, 'package.json'), '{"version":"0.0.0"}');
  assert.deepEqual(await shownVersionOf(root, { mode: 'local', sha }), {});
  assert.deepEqual(await shownVersionOf(root, undefined), {});
});

test('Android: a versão vem do versionName do próprio APK, junto da leitura do id', () => {
  const badging = "package: name='br.com.exemplo.app' versionCode='42' versionName='3.1.0' platformBuildVersionName='14'\nsdkVersion:'24'";
  assert.equal(versionNameOf(badging), '3.1.0');
  assert.equal(versionNameOf("package: name='x' versionCode='1'"), null);
  assert.equal(labelOf("package: name='x'\napplication-label:'Meu App'\napplication-label-pt:'Meu Aplicativo'"), 'Meu App');
  assert.equal(labelOf("package: name='x'"), null);
  assert.equal(labelOf("package: name='x'\napplication-label:'Joe's App'\napplication-label-pt:'Joe'"), "Joe's App", 'o apóstrofo faz parte do nome');
});

if (process.platform === 'darwin') test('iPhone: a versão vem do CFBundleShortVersionString do próprio .app, na leitura do id', async t => {
  const { readInstallable } = await import('../../../../../src/contexts/build/infrastructure/native/capacitor/package-info.mjs');
  const root = await fixture(t);
  const app = path.join(root, 'App.app');
  await mkdir(app, { recursive: true });
  await writeFile(path.join(app, 'Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleDisplayName</key><string>Meu App</string><key>CFBundleIdentifier</key><string>br.com.exemplo.app</string><key>CFBundleShortVersionString</key><string>2.7.1</string></dict></plist>');
  const info = await readInstallable(app);
  assert.deepEqual([info.appId, info.version, info.name], ['br.com.exemplo.app', '2.7.1', 'Meu App']);
});

test('o tipo de cada item da lista vem do que o registro gravou: modo, origem e projeto ligado, e nunca fica vazio nem errado', () => {
  assert.deepEqual(kindLabels, { dev: 'Desenvolver', branch: 'Testar uma branch', install: 'Instalação' });
  const cases = [
    ['local com Live Reload', { sourceMode: 'local', liveReload: { state: 'ACTIVE' } }, 'Desenvolver'],
    ['local sem Live Reload', { sourceMode: 'local', liveReload: { state: 'UNAVAILABLE' } }, 'Desenvolver'],
    ['local na web', { sourceMode: 'local', platform: 'web' }, 'Desenvolver'],
    ['branch no aparelho', { sourceMode: 'ref', ref: 'develop', platform: 'ios' }, 'Testar uma branch'],
    ['tag no navegador', { sourceMode: 'ref', ref: 'v1.0.0', platform: 'web' }, 'Testar uma branch'],
    ['provedor ligado, local', { sourceMode: 'local', usedBy: [{ id: 'x' }] }, 'Desenvolver'],
    ['provedor ligado, branch', { sourceMode: 'ref', ref: 'feat/x', usedBy: [{ id: 'x' }] }, 'Testar uma branch'],
    ['sem modo gravado ainda', { state: 'CREATED' }, 'Desenvolver'],
    ['o modo do intent vale mesmo sem o do estado (falha antes de preparar o código)', { state: 'FAILED', intent: { sourceMode: 'ref', ref: 'develop' } }, 'Testar uma branch'],
    ['aceita, ainda sem estado: já traz o modo', { state: 'STARTING', sourceMode: 'ref', ref: 'develop' }, 'Testar uma branch'],
    ['instalação de branch', { source: { kind: 'branch', ref: 'develop' } }, 'Instalação'],
    ['instalação de arquivo', { source: { kind: 'file', name: 'app.apk' } }, 'Instalação'],
  ];
  for (const [name, item, expected] of cases) assert.equal(kindLabel(item), expected, name);
});

test('versão e código são campos separados, e o que não tem nada a dizer fica vazio', () => {
  assert.deepEqual(sessionCodeParts({ sourceMode: 'ref', ref: 'develop', appVersion: '1.4.2', commitSha: 'a1b2c3d4e5' }), { version: 'v1.4.2', code: 'develop · a1b2c3d' });
  assert.deepEqual(sessionCodeParts({ sourceMode: 'local', commit: { branch: 'develop' }, appVersion: '8.0.0', commitSha: '71894764ac' }), { version: 'v8.0.0', code: 'develop · 7189476' });
  assert.deepEqual(sessionCodeParts({ sourceMode: 'local' }), { version: '', code: '' });
  assert.deepEqual(sessionCodeParts({ sourceMode: 'ref', ref: 'develop' }), { version: '', code: 'develop' });
  assert.deepEqual(installCodeParts({ source: { kind: 'branch', ref: 'develop', version: '1.4.2', commit: 'a1b2c3d4e5' } }), { version: 'v1.4.2', code: 'develop · a1b2c3d' }, 'o commit tem 7 caracteres, como na sessão');
  assert.deepEqual(installCodeParts({ source: { kind: 'branch', ref: 'develop' } }), { version: '', code: 'develop' });
  assert.deepEqual(installCodeParts({ source: { kind: 'file', name: 'app.apk', version: '1.4.2' } }), { version: 'v1.4.2', code: '' });
  assert.deepEqual(installCodeParts({ source: { kind: 'file', name: 'app.apk' } }), { version: '', code: '' });
});
