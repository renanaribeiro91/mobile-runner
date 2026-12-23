import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { appInstalled, installApp } from '../../src/contexts/devices/infrastructure/app-install.mjs';
import { cableSerialFor } from '../../src/contexts/devices/infrastructure/android/adb-devices.mjs';
import { installOnIphone, removeIphoneApp } from '../../src/contexts/devices/infrastructure/ios/iphone-app.mjs';
import { androidInstallFailure, iosDeviceFailure } from '../../src/contexts/devices/infrastructure/device-failures.mjs';
import { createApprovals } from '../../src/shared/domain/approvals.mjs';
import { forgetInstalledBuild, installedBuild, installedStamp, swapInstalledApp } from '../../src/contexts/installs/infrastructure/installed-apps.mjs';
import { fixture } from '../helpers.mjs';

const ioCode = text => iosDeviceFailure({ stderr: text }, 'APP_INSTALL_FAILED').code;
const adbCode = (text, profile) => androidInstallFailure({ stderr: text }, profile).code;

test('devicectl: cada causa real de instalação vira o código dela, uma só mensagem', () => {
  assert.equal(ioCode('ERROR: Failed to install the app on the device. (com.apple.dt.CoreDeviceError error 3002)\n  NSLocalizedFailureReason = No space left on device (NSPOSIXErrorDomain error 28)'), 'DEVICE_STORAGE_FULL');
  assert.equal(ioCode('ERROR: Failed to install the app on the device.\n  ApplicationVerificationFailed: The provisioning profile does not include the device (0xe8008012)'), 'IOS_PROFILE_DEVICE_MISSING');
  assert.equal(ioCode('ERROR: A valid provisioning profile for this executable was not found. (0xe8008015)'), 'IOS_PROFILE_DEVICE_MISSING');
  assert.equal(ioCode('ERROR: The tunnel connection to the device was lost. (com.apple.dt.CoreDeviceError error 4000)'), 'IOS_CONNECTION_LOST');
  assert.equal(ioCode('ERROR: Timed out while waiting for the device. '), 'IOS_CONNECTION_LOST');
  assert.equal(ioCode('ERROR: Developer Mode is disabled on the device.'), 'IOS_DEVELOPER_MODE_OFF');
  assert.equal(ioCode('ERROR: The device is locked.'), 'IOS_DEVICE_LOCKED');
  assert.equal(ioCode('ERROR: blocked by MDM policy'), 'IOS_INSTALL_BLOCKED_MDM');
  assert.equal(ioCode('ERROR: something never seen'), 'APP_INSTALL_FAILED');
});

test('adb: só a mensagem exata do pm vira política; erro de permissão de outro tipo não é falso bloqueio', () => {
  const work = { kind: 'work' };
  assert.equal(adbCode('Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]', work), 'ANDROID_INSTALL_RESTRICTED');
  assert.equal(adbCode("java.lang.SecurityException: Shell does not have permission to access user 10", work), 'ANDROID_INSTALL_RESTRICTED');
  assert.equal(adbCode('Failure [INSTALL_FAILED_INVALID_APK: SecurityException reading manifest]', work), 'APP_INSTALL_FAILED');
  assert.equal(adbCode('Error: the device policy of the screen timeout', work), 'APP_INSTALL_FAILED');
  assert.equal(adbCode('Exception occurred while executing: User 10 is not running', work), 'ANDROID_PROFILE_NOT_RUNNING');
  assert.equal(adbCode('Failure [INSTALL_FAILED_INTERNAL_ERROR: the package manager is not running yet]', work), 'APP_INSTALL_FAILED');
});

test('iPhone: porcentagem real vira progresso a cada 10%; instalação limpa antes', async () => {
  const messages = [];
  const result = await installOnIphone('iphone:AAAA', '/x/app.ipa', { onProgress: message => messages.push(message), ctl: async (_args, _timeout, { onOutput }) => {
    for (const text of ['Acquired tunnel connection to device.\n', 'Installing: 3%\n', 'Installing: 12%\r', 'Installing: 15%\r', 'Installing: 42%\r', 'Installing: 100%\n']) onOutput(text);
    return { installed: true };
  } });
  assert.deepEqual(result, { installed: true });
  assert.deepEqual(messages, ['Enviando o app ao iPhone… 3%', 'Enviando o app ao iPhone… 15%', 'Enviando o app ao iPhone… 42%', 'Enviando o app ao iPhone… 100%']);
});

test('iPhone: envio parado por Wi-Fi tenta de novo uma vez e então diz que a conexão sem fio está lenta; no cabo, diz que a conexão caiu', async () => {
  for (const [transport, code] of [['localNetwork', 'IOS_INSTALL_STALLED'], ['wired', 'IOS_CONNECTION_LOST']]) {
    let calls = 0; const messages = [];
    await assert.rejects(installOnIphone('iphone:AAAA', '/x/app.ipa', { onProgress: message => messages.push(message), transportOf: async () => transport,
      ctl: async () => { calls++; throw Object.assign(new Error('IDLE_TIMEOUT'), { idle: true, stderr: '' }); } }), { code });
    assert.equal(calls, 2, 'uma nova tentativa automática, não mais');
    assert.equal(messages.length, 1);
  }
});

test('iPhone: falha transitória vira nova tentativa e funciona; outra causa não repete', async () => {
  let calls = 0;
  const ok = await installOnIphone('iphone:AAAA', '/x/app.ipa', { transportOf: async () => 'localNetwork', ctl: async () => { if (calls++ === 0) throw Object.assign(new Error('x'), { stderr: 'The tunnel connection was lost (error 4000)' }); return 'ok'; } });
  assert.equal(ok, 'ok'); assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(installOnIphone('iphone:AAAA', '/x/app.ipa', { transportOf: async () => 'wired', ctl: async () => { calls++; throw Object.assign(new Error('x'), { stderr: 'Developer Mode is disabled' }); } }), { stderr: 'Developer Mode is disabled' });
  assert.equal(calls, 1);
});

test('iPhone: app de desenvolvimento é removido; da loja só com confirmação', async () => {
  const listing = builtByDeveloper => async args => { listed.push(args.slice(0, 3).join(' ')); return args[2] === 'apps' ? { apps: [{ bundleIdentifier: 'br.com.exemplo.app.dsv', builtByDeveloper }] } : {}; };
  let listed = [];
  assert.deepEqual(await removeIphoneApp('iphone:AAAA', 'br.com.exemplo.app.dsv', { ctl: listing(true) }), { reinstalled: true });
  assert.ok(listed.includes('device uninstall app'));
  listed = [];
  assert.deepEqual(await removeIphoneApp('iphone:AAAA', 'br.com.exemplo.app.dsv', { ctl: listing(false) }), { reinstalled: false, kept: 'store' });
  assert.ok(!listed.includes('device uninstall app'));
  listed = [];
  assert.equal((await removeIphoneApp('iphone:AAAA', 'br.com.exemplo.app.dsv', { ctl: listing(false), confirm: async () => true })).reinstalled, true);
  assert.deepEqual(await removeIphoneApp('iphone:AAAA', 'br.com.exemplo.outro', { ctl: async () => ({ apps: [] }) }), { reinstalled: false });
});

test('a pergunta da instalação espera o sim ou o não da pessoa, e o Parar encerra a espera', async () => {
  const asked = [];
  const approvals = createApprovals({ ask: request => asked.push(request) });
  const yes = approvals.confirm({ op: 'replace_app', app: 'br.com.exemplo.app' });
  approvals.grant(asked[0].id);
  assert.equal(await yes, true);
  const no = approvals.confirm({ op: 'replace_app' });
  approvals.deny(asked[1].id);
  assert.equal(await no, false);
  const controller = new AbortController();
  const stopped = approvals.confirm({ op: 'replace_app' }, { signal: controller.signal });
  controller.abort();
  assert.equal(await stopped, false);
  assert.equal(await approvals.confirm({ op: 'replace_app' }, { timeoutMs: 5 }), false, 'sem resposta não apaga');
});

test('dois ambientes com o mesmo id: o segundo sabe quem foi substituído; ids diferentes não se encontram', async t => {
  const root = await fixture(t);
  assert.equal(await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'producao'), undefined);
  assert.equal(await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app.dsv', 'desenvolvimento'), undefined);
  assert.equal(await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'desenvolvimento'), 'producao');
  assert.equal(await swapInstalledApp(root, 'OUTRO', 'br.com.exemplo.app', 'desenvolvimento'), undefined);
});

test('o build que o Runner instalou fica marcado no aparelho; outro build, ou uma instalação fora da sessão, apaga a marca', async t => {
  const root = await fixture(t);
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), undefined);
  await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'desenvolvimento', 'a'.repeat(64));
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), 'a'.repeat(64));
  assert.equal(await installedBuild(root, 'OUTRO', 'br.com.exemplo.app'), undefined);
  await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'desenvolvimento', 'b'.repeat(64));
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), 'b'.repeat(64));
  await forgetInstalledBuild(root, 'R58M', 'br.com.exemplo.app');
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), undefined);
  assert.equal(await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'producao'), 'desenvolvimento', 'o ambiente continua conhecido');
  await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'desenvolvimento', 'c'.repeat(64), { user: 'work', stamp: 'T1' });
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app', 'work'), 'c'.repeat(64));
  assert.equal(await installedStamp(root, 'R58M', 'br.com.exemplo.app', 'work'), 'T1');
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app', 'personal'), undefined, 'cada perfil do Android tem o seu registro');
  assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), undefined, 'o registro sem perfil não é o do perfil');
  await forgetInstalledBuild(root, 'R58M', 'br.com.exemplo.app', 'work');
  assert.equal(await installedStamp(root, 'R58M', 'br.com.exemplo.app', 'work'), undefined);
});

test('registro do que está instalado estragado vale como "não sei": a sessão segue e a próxima instalação grava um bom', async t => {
  const root = await fixture(t);
  for (const broken of ['{"R58M|br', 'null', '[]']) {
    await writeFile(path.join(root, 'installed-apps.json'), broken);
    assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), undefined);
    await swapInstalledApp(root, 'R58M', 'br.com.exemplo.app', 'producao', 'a'.repeat(64));
    assert.equal(await installedBuild(root, 'R58M', 'br.com.exemplo.app'), 'a'.repeat(64));
  }
});

test('o app está no aparelho só quando o aparelho confirma; qualquer dúvida é "não está"', async () => {
  const device = 'iphone:00008110-001A2B3C4D5E';
  const answer = apps => async () => ({ apps });
  assert.equal(await appInstalled('ios', device, 'br.com.exemplo.app', { ctl: answer([{ url: 'file:///app/' }]) }), true);
  assert.equal(await appInstalled('ios', device, 'br.com.exemplo.app', { ctl: answer([]) }), false);
  assert.equal(await appInstalled('ios', device, 'br.com.exemplo.app', { ctl: async () => { throw new Error('sem resposta'); } }), false);
  assert.equal(await appInstalled('ios', device, 'nome inválido; rm', { ctl: answer([{ url: 'x' }]) }), false);
});

test('cabo: um aparelho por Wi-Fi que também está plugado usa o serial do cabo', async () => {
  const exec = async (_adb, args) => args.includes('getprop') ? 'R58M123\n' : 'List of devices attached\nR58M123\tdevice\n192.168.0.5:5555\tdevice\n';
  assert.equal(await cableSerialFor('adb', '192.168.0.5:5555', exec), 'R58M123');
  assert.equal(await cableSerialFor('adb', 'R58M123', exec), undefined, 'já é o cabo');
  assert.equal(await cableSerialFor('adb', 'adb-XYZ._adb-tls-connect._tcp', async (_a, args) => args.includes('getprop') ? 'ZZZ' : 'List of devices attached\n'), undefined);
});

async function fakeAdb(t, script) {
  const sdk = await mkdtemp(path.join(os.tmpdir(), 'fake-sdk-'));
  const log = path.join(sdk, 'calls.log');
  await mkdir(path.join(sdk, 'platform-tools'));
  await writeFile(path.join(sdk, 'platform-tools', 'adb'), `#!/bin/sh\necho "$@" >> "${log}"\n${script}`);
  await chmod(path.join(sdk, 'platform-tools', 'adb'), 0o755);
  const saved = process.env.ANDROID_HOME;
  process.env.ANDROID_HOME = sdk;
  t.after(() => { if (saved === undefined) delete process.env.ANDROID_HOME; else process.env.ANDROID_HOME = saved; });
  return log;
}
const users = "Users:\\n\\tUserInfo{0:Owner:4c13} running\\n\\tUserInfo{10:Trabalho:1030} running\\n\\tUserInfo{11:Clone:1010} running\\n\\tUserInfo{12:Espaço privado:1090}";

test('perfil de trabalho: install --user recusado pelo perfil gerenciado instala no dono e adiciona ao perfil com install-existing', { skip: process.platform === 'win32' }, async t => {
  const log = await fakeAdb(t, `case "$*" in
  *"pm list users"*) printf "${users}\\n" ;;
  *"install --user 10"*) echo "Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]"; exit 1 ;;
  *"install-existing --user 10 br.com.exemplo.app"*) echo "Package br.com.exemplo.app installed for user: 10" ;;
esac\n`);
  const put = await installApp('android', 'R58M123', '/x/app.apk', 'br.com.exemplo.app', { androidUser: 'work' });
  assert.equal(put.reinstalled, false);
  const calls = (await readFile(log, 'utf8')).split('\n');
  assert.ok(calls.some(call => /install --user 10 -r -t -d \/x\/app\.apk/.test(call)));
  assert.ok(calls.some(call => /-s R58M123 install -r -t -d \/x\/app\.apk$/.test(call)), 'depois instala no usuário 0');
  assert.ok(calls.some(call => /pm install-existing --user 10 br\.com\.exemplo\.app/.test(call)));
  assert.ok(!calls.some(call => /--user (11|12)\b/.test(call)), 'clone e espaço privado nunca são o perfil de trabalho');
});

test('perfil de trabalho: erro de outra natureza não dispara o desvio nem vira falso bloqueio', { skip: process.platform === 'win32' }, async t => {
  await fakeAdb(t, `case "$*" in
  *"pm list users"*) printf "${users}\\n" ;;
  *"install --user 10"*) echo "Failure [INSTALL_FAILED_NO_MATCHING_ABIS: Failed to extract native libraries]"; exit 1 ;;
esac\n`);
  await assert.rejects(installApp('android', 'R58M123', '/x/app.apk', 'br.com.exemplo.app', { androidUser: 'work' }), { code: 'ANDROID_INSTALL_NO_COMPATIBLE_ABI' });
});
