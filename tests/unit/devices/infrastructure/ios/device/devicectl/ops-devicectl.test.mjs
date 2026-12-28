import test from 'node:test';
import assert from 'node:assert/strict';
import { granted } from '../../../../../../support/core/approval.mjs';
import { createDeviceControl } from '../../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { allOpKeys } from '../../../../../../../src/contexts/devices/domain/control/environment/device-ops.mjs';
import { createDevicectlOps, devicectlFailure } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/devicectl/ops-devicectl.mjs';

const ID = '64A96948-C9D6-5972-8162-3C38F2C44B98';
function setup({ fail } = {}) {
  const calls = [], marks = [];
  const devicectl = async args => { calls.push(args); if (fail) throw fail; return args.includes('apps') ? { apps: [{ bundleIdentifier: 'com.b.app' }, { bundleIdentifier: 'com.a.app' }, {}] } : {}; };
  const operations = createDevicectlOps({ devicectl, deviceId: ID, appId: 'com.x.app', terminate: async app => { marks.push(`terminate ${app}`); }, running: async app => app === 'com.x.app' });
  return { calls, marks, control: createDeviceControl({ operations, platform: 'ios', newToken: () => 'T' }) };
}

test('abrir, instalar, desinstalar (com aprovação), estado e lista usam os subcomandos conferidos do devicectl, com o aparelho certo', async () => {
  const { calls, marks, control } = setup();
  await control.operate('app', 'launch', {});
  assert.deepEqual(calls.at(-1), ['device', 'process', 'launch', '--device', ID, 'com.x.app']);
  await control.operate('app', 'terminate', { params: { app: 'com.y.app' } });
  assert.deepEqual(marks, ['terminate com.y.app']);
  await control.operate('app', 'install', { params: { path: '/tmp/App.ipa' } });
  assert.deepEqual(calls.at(-1), ['device', 'install', 'app', '--device', ID, '/tmp/App.ipa']);
  await control.operate('app', 'uninstall', { confirm: await granted(control, () => control.operate('app', 'uninstall', {})) });
  assert.deepEqual(calls.at(-1), ['device', 'uninstall', 'app', '--device', ID, 'com.x.app']);
  assert.deepEqual((await control.operate('app', 'state', {})).resultado, { app: 'com.x.app', running: true });
  assert.deepEqual((await control.operate('app', 'list', {})).resultado, { apps: ['com.a.app', 'com.b.app'] });
  await control.operate('app', 'open_url', { params: { url: 'https://example.com/a' } });
  assert.deepEqual(calls.at(-1), ['device', 'process', 'launch', '--device', ID, '--payload-url', 'https://example.com/a', 'com.apple.mobilesafari']);
  await assert.rejects(control.operate('app', 'install', { params: { path: '/tmp/App.apk' } }), { code: 'ARGUMENT_INVALID' });
});

test('o que o iOS não oferece por comando diz o motivo, e capabilities mostra só o que existe', async () => {
  const { control } = setup();
  const report = control.capabilities().operations;
  const offered = allOpKeys().filter(key => report[key].via);
  assert.deepEqual(offered, ['app.launch', 'app.terminate', 'app.relaunch', 'app.install', 'app.uninstall', 'app.state', 'app.list', 'app.open_url', 'system.add_file']);
  for (const key of allOpKeys().filter(item => !report[item].via)) assert.ok(report[key].reason.length > 20, key);
  await assert.rejects(control.operate('location', 'set', { params: { latitude: 1, longitude: 2 } }), error => error.code === 'OPERATION_UNSUPPORTED' && /Simulador/.test(error.details.reason));
  await assert.rejects(control.operate('app', 'clear_data', { }), { code: 'OPERATION_UNSUPPORTED' });
});

test('a falha do devicectl vira o código que diz o que fazer no aparelho, ou a linha que ele imprimiu', async () => {
  assert.equal(devicectlFailure({ stderr: 'ERROR: Developer Mode is disabled on the device.' }).code, 'IOS_DEVELOPER_MODE_OFF');
  assert.equal(devicectlFailure({ stdout: 'Unable to launch because the device was not, or could not be, unlocked.' }).code, 'IOS_DEVICE_LOCKED');
  const other = devicectlFailure({ stderr: 'Command failed\nERROR: The application is not installed. (com.apple.dt.CoreDeviceError error 10)' });
  assert.equal(other.code, 'DEVICE_OPERATION_FAILED');
  assert.match(other.details.reason, /^The application is not installed/);
  const { control } = setup({ fail: Object.assign(new Error('x'), { stderr: 'ERROR: The device is locked.' }) });
  await assert.rejects(control.operate('app', 'launch', {}), { code: 'IOS_DEVICE_LOCKED' });
});
