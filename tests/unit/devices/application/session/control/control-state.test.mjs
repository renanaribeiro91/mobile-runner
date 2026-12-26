import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceControl } from '../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createIosNative } from '../../../../../../src/contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { deviceAvailability, iosDeviceFailure, iosServiceInterrupted } from '../../../../../../src/contexts/devices/infrastructure/connection/failures/device-failures.mjs';
import { controlAction, problemState } from '../../../../../../src/contexts/devices/domain/identity/state/device-states.mjs';
import { RunnerError } from '../../../../../../src/shared/domain/errors/errors.mjs';

/** Every platform the Runner drives hands the core one adapter shape; only the data of its state differs. */
const platforms = [
  ['web', () => ({ web: { observe: async () => ({ nodes: [] }) } })],
  ['android emulador', source => ({ native: { ...source, observe: async () => ({ nodes: [] }) } })],
  ['android físico', source => ({ native: { ...source, observe: async () => ({ nodes: [] }) } })],
  ['iPhone Simulador', source => ({ native: { ...source, observe: async () => ({ nodes: [] }) } })],
  ['iPhone físico', source => ({ native: { ...source, observe: async () => ({ nodes: [] }) } })],
];
const clock = () => { let at = 1000; return { now: () => at, pass: ms => { at += ms; } }; };

test('preparando é preparando enquanto o agente do aparelho trabalha: o prazo é só o dele, que falha com a causa; pronto limpa o estado', () => {
  for (const [name, adapters] of platforms.slice(1)) {
    const time = clock();
    let phase = 'preparing';
    const control = createDeviceControl({ ...adapters({ state: () => phase, reason: () => 'o agente está abrindo' }), platform: 'device', now: time.now });
    assert.equal(control.capabilities().state, 'preparing', name);
    time.pass(10 * 60000);
    const waiting = control.capabilities();
    assert.deepEqual([waiting.state, waiting.code, waiting.action], ['preparing', undefined, undefined], `${name}: nenhum segundo prazo vira falha`);
    phase = 'blocked';
    assert.equal(control.capabilities().state, 'blocked', name);
    phase = 'ready';
    assert.deepEqual([control.capabilities().state, control.capabilities().code], ['ready', undefined], name);
  }
});

test('plataforma sem etapa de preparo (navegador, Android sem estado) fica pronta e sem ação', () => {
  for (const [name, adapters] of platforms.slice(0, 1)) {
    const control = createDeviceControl({ ...adapters({}), now: clock().now });
    assert.deepEqual([control.capabilities().state, control.capabilities().action], ['ready', undefined], name);
  }
});

test('não encontrado, bloqueado e ocupado são estados diferentes, cada um com o motivo e a ação de verificar de novo', () => {
  const cases = [['DEVICE_UNREACHABLE', 'notfound'], ['DEVICE_BUSY', 'busy'], ['IOS_DEVICE_LOCKED', 'blocked'], ['IOS_DEVICE_NOT_TRUSTED', 'blocked'],
    ['DEVICE_NOT_READY', 'blocked'], ['IOS_DEVICE_USB_REQUIRED', 'blocked'], ['WDA_UNAVAILABLE', 'blocked']];
  for (const [name, adapters] of platforms.slice(1)) {
    for (const [code, state] of cases) {
      const control = createDeviceControl({ ...adapters({ state: () => problemState(code), problem: () => code, reason: () => 'o motivo' }), now: clock().now });
      const caps = control.capabilities();
      assert.deepEqual([caps.state, caps.code, caps.reason, caps.action], [state, code, 'o motivo', 'recheck'], `${name} ${code}`);
    }
  }
  assert.equal(controlAction('failed'), 'retry');
  assert.equal(controlAction('ready'), undefined);
});

test('o agente do iPhone diz o estado pelo código da falha: ocioso e abrindo é preparando, pronto é pronto', () => {
  const stateWith = (phase, failure) => createIosNative({ wda: { ready: async () => ({}), state: () => phase, reason: () => '', warm() {}, failure: () => failure } }).state();
  assert.equal(stateWith('idle'), 'preparing');
  assert.equal(stateWith('building'), 'preparing');
  assert.equal(stateWith('launching'), 'preparing');
  assert.equal(stateWith('ready'), 'ready');
  assert.equal(stateWith('failed', new RunnerError('DEVICE_UNREACHABLE')), 'notfound');
  assert.equal(stateWith('failed', new RunnerError('DEVICE_BUSY')), 'busy');
  assert.equal(stateWith('failed', new RunnerError('IOS_DEVICE_LOCKED')), 'blocked');
  assert.equal(stateWith('failed', new RunnerError('WDA_BUILD_FAILED')), 'blocked');
});

test('o que o xcodebuild, o simctl e o devicectl imprimem separa aparelho que não está, aparelho em uso e aparelho que recusa', () => {
  const cases = [['Unable to find a device matching the provided destination specifier', 'DEVICE_UNREACHABLE'], ['No devices found', 'DEVICE_UNREACHABLE'],
    ['The device is busy', 'DEVICE_BUSY'], ['Resource busy', 'DEVICE_BUSY'], ['developer mode is disabled', 'IOS_DEVELOPER_MODE_OFF'], ['passcode locked', 'IOS_DEVICE_LOCKED']];
  for (const [text, code] of cases) assert.equal(iosDeviceFailure({ message: text }, 'NONE').code, code, text);
  assert.equal(deviceAvailability({ message: 'tudo certo' }), undefined);
});

test('serviço do teste interrompido tenta de novo; perfil não confiável, aparelho bloqueado e erro de assinatura caem no código certo, não em "interrompido"', () => {
  const interrupted = ['Testing failed: Mach error -308 (ipc/mig) server died', 'Failed to install or launch the test runner', 'testmanagerd interrupted'];
  for (const text of interrupted) assert.equal(iosServiceInterrupted(text), true, text);
  const others = [
    'Failed to install or launch the test runner: The request to open "com.exemplo.WebDriverAgentRunner" failed. The application could not be launched because the profile has not been explicitly trusted by the user.',
    'Failed to install or launch the test runner. Could not launch because the device is locked',
    'Failed to install or launch the test runner: Code Signing error: No signing certificate "iOS Development" found',
    'Failed to install or launch the test runner: Provisioning profile "iOS Team Provisioning Profile" doesn\'t include the currently selected device',
    'Failed to install or launch the test runner: ProcessException: entitlements not valid',
  ];
  for (const text of others) assert.equal(iosServiceInterrupted(text), false, text);
});
