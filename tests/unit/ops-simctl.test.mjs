import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { granted } from './approval.mjs';
import { createSimctlOps, simctlFailure, userApps } from '../../src/infrastructure/control/ops-simctl.mjs';
import { createDeviceControl } from '../../src/application/device-control.mjs';
import { allOpKeys } from '../../src/domain/device-ops.mjs';

const listing = readFileSync(new URL('../fixtures/wda/listapps.txt', import.meta.url), 'utf8');
// What `xcrun simctl` printed on this Mac when it refused (stderr of the real command).
const REFUSALS = {
  launch: 'An error was encountered processing the command (domain=FBSOpenApplicationServiceErrorDomain, code=4):\nSimulator device failed to launch com.not.installed.\nUnderlying error (domain=FBSOpenApplicationServiceErrorDomain, code=4):\n\tThe request to open "com.not.installed" failed.\n',
  terminate: 'An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=3):\nSimulator device failed to terminate com.not.running.app.\nfound nothing to terminate\nUnderlying error (domain=NSPOSIXErrorDomain, code=3):\n',
  openurl: 'An error was encountered processing the command (domain=NSOSStatusErrorDomain, code=-50):\nSimulator device failed to open notaurl.\n',
};

function sim({ appId = 'com.example.app', failing = {}, outputs = {}, rotate } = {}) {
  const calls = [], files = [];
  const simctl = async (verb, args) => {
    calls.push([verb, ...args]);
    if (verb === 'push') files.push(JSON.parse(readFileSync(args[1], 'utf8')), args[1]);
    if (failing[verb]) throw Object.assign(new Error(`Command failed: xcrun simctl ${verb}`), { stderr: failing[verb] });
    return outputs[verb] ?? '';
  };
  const operations = createSimctlOps({ simctl, appId, rotate });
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

test('desinstalar sem a aprovação da pessoa não chega ao simctl; limpar dados diz que o simctl não tem comando', async () => {
  const { control, calls } = sim();
  await assert.rejects(control.operate('app', 'uninstall', {}), { code: 'CONFIRMATION_REQUIRED' });
  assert.deepEqual(calls, []);
  await assert.rejects(control.operate('app', 'clear_data', {}), error => error.code === 'OPERATION_UNSUPPORTED' && /simctl não tem um comando/.test(error.details.reason));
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

test('girar a tela usa o agente do iOS; automático e o que o simctl não tem dizem por quê', async () => {
  const turned = [];
  const { control } = sim({ rotate: async orientation => { turned.push(orientation); } });
  await control.operate('system', 'rotation', { params: { orientation: 'landscape' } });
  assert.deepEqual(turned, ['landscape']);
  await assert.rejects(control.operate('system', 'rotation', { params: { orientation: 'auto' } }), { code: 'OPERATION_UNSUPPORTED' });
  assert.match(sim().control.capabilities().operations['system.rotation'].reason, /precisa do agente do iOS/);
});

test('capacidades do Simulador: o que roda e o que não roda, cada um com motivo, para todas as operações do catálogo', () => {
  const { operations } = sim().control.capabilities();
  assert.deepEqual(Object.keys(operations).sort(), allOpKeys().sort());
  const running = Object.entries(operations).filter(([, info]) => info.via).map(([key]) => key).sort();
  assert.deepEqual(running, ['app.install', 'app.launch', 'app.list', 'app.open_url', 'app.relaunch', 'app.state', 'app.terminate', 'app.uninstall', 'environment.content_size',
    'location.clear', 'location.set', 'permissions.grant', 'permissions.reset', 'permissions.revoke', 'system.notification', 'system.status_bar', 'system.status_bar_clear']);
  for (const [key, info] of Object.entries(operations)) if (!info.via) assert.ok(info.reason.length > 20, `${key} diz por quê`);
});
