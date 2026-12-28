import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { granted } from '../../../../../../support/core/approval.mjs';
import { createSimctlOps, simctlFailure, userApps } from '../../../../../../../src/contexts/devices/infrastructure/ios/simulator/operations/ops-simctl.mjs';
import { createDeviceControl } from '../../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { allOpKeys } from '../../../../../../../src/contexts/devices/domain/control/environment/device-ops.mjs';

const listing = readFileSync(new URL('../../../../../../fixtures/wda/apps/listapps.txt', import.meta.url), 'utf8');
// What `xcrun simctl` printed on this Mac when it refused (stderr of the real command).
const REFUSALS = {
  launch: 'An error was encountered processing the command (domain=FBSOpenApplicationServiceErrorDomain, code=4):\nSimulator device failed to launch com.not.installed.\nUnderlying error (domain=FBSOpenApplicationServiceErrorDomain, code=4):\n\tThe request to open "com.not.installed" failed.\n',
  terminate: 'An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=3):\nSimulator device failed to terminate com.not.running.app.\nfound nothing to terminate\nUnderlying error (domain=NSPOSIXErrorDomain, code=3):\n',
  openurl: 'An error was encountered processing the command (domain=NSOSStatusErrorDomain, code=-50):\nSimulator device failed to open notaurl.\n',
};

function sim({ appId = 'com.example.app', failing = {}, outputs = {}, root } = {}) {
  const calls = [], files = [];
  const simctl = async (verb, args) => {
    calls.push([verb, ...args]);
    if (verb === 'push') files.push(JSON.parse(readFileSync(args[1], 'utf8')), args[1]);
    if (failing[verb]) throw Object.assign(new Error(`Command failed: xcrun simctl ${verb}`), { stderr: failing[verb] });
    return outputs[verb] ?? '';
  };
  const operations = createSimctlOps({ simctl, appId, ...(root ? { root } : {}) });
  return { calls, files, operations, control: createDeviceControl({ operations, platform: 'ios' }) };
}

test('a lista de apps lê a saída real do simctl e deixa de fora o agente que o Runner instalou', () => {
  assert.deepEqual(userApps(listing), []);
  assert.deepEqual(userApps('{\n    "com.b.app" =     {\n        ApplicationType = User;\n    };\n    "com.a.app" =     {\n        ApplicationType = User;\n    };\n    "com.apple.x" =     {\n        ApplicationType = System;\n    };\n}'), ['com.a.app', 'com.b.app']);
});

test('as frases do simctl que recusou viram o motivo, sem o envelope "An error was encountered"', () => {
  assert.equal(simctlFailure({ stderr: REFUSALS.launch }).details.reason, 'Simulator device failed to launch com.not.installed.');
  assert.equal(simctlFailure({ stderr: REFUSALS.openurl }).details.reason, 'Simulator device failed to open notaurl.');
  assert.equal(simctlFailure({}).details.reason, 'sem resposta do Simulador');
});

test('app: abrir, fechar, instalar e desinstalar chamam o simctl certo; fechar app que não roda não é erro; abrir app que não existe diz o motivo', async () => {
  const { control, calls } = sim({ failing: { terminate: REFUSALS.terminate } });
  await control.operate('app', 'launch', {});
  await control.operate('app', 'terminate', { params: { app: 'com.other.app' } });
  await control.operate('app', 'install', { params: { path: '/tmp/Build/Foo.app' } });
  await control.operate('app', 'uninstall', { confirm: await granted(control, () => control.operate('app', 'uninstall', {})) });
  assert.deepEqual(calls, [['launch', 'com.example.app'], ['terminate', 'com.other.app'], ['install', '/tmp/Build/Foo.app'], ['uninstall', 'com.example.app']]);
  await assert.rejects(control.operate('app', 'install', { params: { path: '/tmp/app.apk' } }), error => error.code === 'ARGUMENT_INVALID' && /\.apk é do Android/.test(error.details.reason));
  const refused = sim({ failing: { launch: REFUSALS.launch } });
  await assert.rejects(refused.control.operate('app', 'launch', { params: { app: 'com.not.installed' } }), error => error.code === 'DEVICE_OPERATION_FAILED' && /failed to launch com.not.installed/.test(error.details.reason));
});

test('desinstalar ou limpar dados sem a aprovação da pessoa não chega ao simctl', async () => {
  const { control, calls } = sim();
  await assert.rejects(control.operate('app', 'uninstall', {}), { code: 'CONFIRMATION_REQUIRED' });
  assert.deepEqual(calls, []);
  await assert.rejects(control.operate('app', 'clear_data', {}), { code: 'CONFIRMATION_REQUIRED' });
  assert.deepEqual(calls, []);
});

test('limpar dados instala de novo uma cópia do próprio app, e só o tira depois de ter a cópia', async t => {
  const place = await fixture(t), bundle = path.join(place, 'Loja.app');
  mkdirSync(bundle); writeFileSync(path.join(bundle, 'Info.plist'), 'app');
  const { operations, calls } = sim({ root: place, outputs: { appinfo: 'ApplicationType = User;', get_app_container: `${bundle}\n` } });
  await operations['app.clear_data'].run({ app: 'com.example.app' });
  assert.deepEqual(calls.map(([verb]) => verb), ['appinfo', 'get_app_container', 'terminate', 'uninstall', 'install']);
  assert.equal(path.basename(calls[4][1]), 'Loja.app');
  assert.notEqual(calls[4][1], bundle);
  assert.equal(existsSync(calls[4][1]), false, 'a cópia não fica no disco');
  const lost = sim({ root: place, outputs: { appinfo: 'ApplicationType = User;', get_app_container: path.join(place, 'nada.app') } });
  await assert.rejects(lost.operations['app.clear_data'].run({ app: 'com.example.app' }));
  assert.ok(!lost.calls.some(([verb]) => verb === 'uninstall'), 'sem a cópia, o app fica');
});

test('arquivo para anexar: foto vai para a galeria, documento para o app Arquivos, e tirar só leva as cópias do Runner', async t => {
  const place = await fixture(t), folder = path.join(place, 'grupo', 'File Provider Storage');
  writeFileSync(path.join(place, 'Recibo ção.pdf'), 'pdf'); writeFileSync(path.join(place, 'foto.png'), 'png');
  const { operations, calls } = sim({ root: place, outputs: { get_app_container: `group.com.apple.FileProvider.LocalStorage\t${path.join(place, 'grupo')}\n` } });
  assert.equal((await operations['system.add_file'].run({ path: path.join(place, 'Recibo ção.pdf') })).name, 'mobile-runner-Recibo-cao.pdf');
  writeFileSync(path.join(folder, 'da-pessoa.pdf'), 'dela');
  await operations['system.add_file'].run({ path: path.join(place, 'foto.png') });
  assert.equal(calls.at(-1)[0], 'addmedia');
  await operations['system.remove_files'].run({});
  assert.equal(existsSync(path.join(folder, 'mobile-runner-Recibo-cao.pdf')), false);
  assert.ok(existsSync(path.join(folder, 'da-pessoa.pdf')));
});

test('biometria aceita ou negada, e a fonte do painel vira a categoria de texto mais próxima do iOS', async () => {
  const { control, calls } = sim();
  await control.operate('system', 'biometric', { params: { action: 'touch' } });
  await control.operate('system', 'biometric', { params: { action: 'remove' } });
  assert.deepEqual(calls.map(call => call.at(-1)), ['com.apple.BiometricKit.enrollmentChanged', 'com.apple.BiometricKit_Sim.pearl.match', 'com.apple.BiometricKit.enrollmentChanged', 'com.apple.BiometricKit_Sim.pearl.nomatch']);
  calls.length = 0;
  for (const scale of [0.9, 1, 1.3]) await control.operate('environment', 'font_scale', { params: { scale } });
  assert.deepEqual(calls.map(call => call.at(-1)), ['small', 'large', 'extra-extra-extra-large']);
});

test('estado do app: roda quando o launchctl lista um pid; app que não está instalado é recusado antes', async () => {
  const installed = 'ApplicationType = User;';
  const running = sim({ outputs: { appinfo: installed, spawn: 'PID\tStatus\tLabel\n4242\t0\tUIKitApplication:com.example.app[01d4][rb-legacy]\n-\t0\tcom.apple.x\n' } });
  assert.deepEqual((await running.control.operate('app', 'state', {})).resultado, { app: 'com.example.app', running: true });
  const crashed = sim({ outputs: { appinfo: installed, spawn: '-\t0\tUIKitApplication:com.example.app[01d4]\n' } });
  assert.equal((await crashed.control.operate('app', 'state', {})).resultado.running, false);
  const missing = sim({ outputs: { appinfo: '{\n    CFBundleIdentifier = "com.example.app";\n}\n' } });
  await assert.rejects(missing.control.operate('app', 'state', {}), error => error.code === 'DEVICE_OPERATION_FAILED' && /não está instalado/.test(error.details.reason));
});

test('localização, permissão, endereço e tamanho do texto: argv exato do simctl', async () => {
  const { control, calls } = sim();
  await control.operate('location', 'set', { params: { latitude: -23.55, longitude: -46.63 } });
  await control.operate('location', 'clear', {});
  await control.operate('permissions', 'grant', { params: { permission: 'photos-add' } });
  await control.operate('permissions', 'revoke', { params: { permission: 'location', app: 'com.other.app' } });
  await control.operate('permissions', 'reset', { confirm: await granted(control, () => control.operate('permissions', 'reset', {})) });
  await control.operate('app', 'open_url', { params: { url: 'https://example.com/a' } });
  await control.operate('environment', 'content_size', { params: { size: 'accessibility-large' } });
  assert.deepEqual(calls, [['location', 'set', '-23.55,-46.63'], ['location', 'clear'], ['privacy', 'grant', 'photos-add', 'com.example.app'], ['privacy', 'revoke', 'location', 'com.other.app'],
    ['privacy', 'reset', 'all'], ['openurl', 'https://example.com/a'], ['ui', 'content_size', 'accessibility-large']]);
});

test('serviço de privacidade que o iOS não tem é recusado com a lista do que existe', async () => {
  const { control, calls } = sim();
  await assert.rejects(control.operate('permissions', 'grant', { params: { permission: 'android.permission.CAMERA' } }), error => error.code === 'ARGUMENT_INVALID' && /photos-add/.test(error.details.reason));
  assert.deepEqual(calls, []);
});

test('notificação: grava o JSON do APNs num arquivo temporário, empurra e apaga o arquivo; app que não existe não finge entrega', async () => {
  const { control, calls, files } = sim({ outputs: { appinfo: 'ApplicationType = User;' } });
  await control.operate('system', 'notification', { params: { title: 'Oi', text: 'Ação concluída' } });
  assert.deepEqual(calls[1].slice(0, 2), ['push', 'com.example.app']);
  assert.deepEqual(files[0], { aps: { alert: { title: 'Oi', body: 'Ação concluída' } } });
  assert.equal(existsSync(files[1]), false);
  const missing = sim({ outputs: { appinfo: '{ CFBundleIdentifier = "com.example.app"; }' } });
  await assert.rejects(missing.control.operate('system', 'notification', { params: { text: 'x' } }), error => error.code === 'DEVICE_OPERATION_FAILED');
  assert.ok(!missing.calls.some(call => call[0] === 'push'));
});

test('barra de status: só as opções dadas viram flags; sem nenhuma é erro; soltar limpa', async () => {
  const { control, calls } = sim();
  await control.operate('system', 'status_bar', { params: { time: '9:41', batteryLevel: 100, dataNetwork: 'wifi' } });
  await control.operate('system', 'status_bar_clear', {});
  assert.deepEqual(calls, [['status_bar', 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--batteryLevel', '100'], ['status_bar', 'clear']]);
  await assert.rejects(control.operate('system', 'status_bar', { params: {} }), { code: 'ARGUMENT_INVALID' });
});

test('capacidades do Simulador: o que roda e o que não roda, cada um com motivo, para todas as operações do catálogo', () => {
  const { operations } = sim().control.capabilities();
  assert.deepEqual(Object.keys(operations).sort(), allOpKeys().sort());
  const running = Object.entries(operations).filter(([, info]) => info.via).map(([key]) => key).sort();
  assert.deepEqual(running, ['app.clear_data', 'app.install', 'app.launch', 'app.list', 'app.open_url', 'app.relaunch', 'app.state', 'app.terminate', 'app.uninstall', 'environment.content_size', 'environment.font_scale',
    'location.clear', 'location.set', 'permissions.grant', 'permissions.reset', 'permissions.revoke', 'system.add_file', 'system.biometric', 'system.notification', 'system.remove_files', 'system.status_bar', 'system.status_bar_clear']);
  for (const [key, info] of Object.entries(operations)) if (!info.via) assert.ok(info.reason.length > 20, `${key} diz por quê`);
});
