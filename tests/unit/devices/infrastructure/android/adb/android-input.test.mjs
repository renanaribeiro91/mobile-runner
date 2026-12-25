import test from 'node:test';
import assert from 'node:assert/strict';
import { androidInputPlan, sendInput } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-input.mjs';
import { adbRunner } from '../../../../../../src/contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { powerOffEmulator } from '../../../../../../src/contexts/devices/infrastructure/android/emulator/emulator.mjs';

const ADB = '/sdk/platform-tools/adb';
const recorder = (answer = () => '') => { const calls = []; return { calls, exec: async (file, args, timeout) => { calls.push([file, ...args]); return answer(args, timeout); }, sleep: async () => {} }; };
const shell = (...args) => [ADB, '-s', 'emulator-5554', 'shell', 'input', ...args];

test('toque, toque longo e deslize: argv exato do adb, sem shell', async () => {
  const fake = recorder();
  await sendInput('android', 'emulator-5554', { action: 'tap', x: 10, y: 20 }, { adb: ADB, ...fake });
  await sendInput('android', 'emulator-5554', { action: 'long_press', x: 10, y: 20 }, { adb: ADB, ...fake });
  await sendInput('android', 'emulator-5554', { action: 'swipe', x: 1, y: 2, x2: 3, y2: 4, durationMs: 100 }, { adb: ADB, ...fake });
  assert.deepEqual(fake.calls, [shell('tap', '10', '20'), shell('swipe', '10', '20', '10', '20', '800'), shell('swipe', '1', '2', '3', '4', '100')]);
});

test('arrastar usa motionevent: DOWN, MOVE em passos, UP; sem suporte cai para swipe', async () => {
  const plan = androidInputPlan({ action: 'drag', x: 0, y: 100, x2: 0, y2: 900, durationMs: 800 });
  assert.deepEqual(plan.steps[0], { args: ['motionevent', 'DOWN', '0', '100'], pauseMs: 150 });
  assert.equal(plan.steps.length, 10);
  assert.deepEqual(plan.steps[1], { args: ['motionevent', 'MOVE', '0', '200'], pauseMs: 100 });
  assert.deepEqual(plan.steps[9], { args: ['motionevent', 'UP', '0', '900'], pauseMs: 0 });
  const old = recorder(args => args.includes('motionevent') ? 'Error: Unknown command: motionevent' : '');
  await sendInput('android', 'emulator-5554', { action: 'drag', x: 0, y: 100, x2: 0, y2: 900, durationMs: 800 }, { adb: ADB, ...old });
  assert.deepEqual(old.calls.at(-1), shell('swipe', '0', '100', '0', '900', '800'));
  assert.equal(old.calls.length, 2);
});

test('texto ASCII escapa o shell do aparelho; acento é recusado com o motivo, nunca enviado errado', async () => {
  const fake = recorder();
  await sendInput('android', 'emulator-5554', { action: 'text', text: "a b&c" }, { adb: ADB, ...fake });
  assert.deepEqual(fake.calls, [shell('text', 'a%sb\\&c')]);
  await assert.rejects(sendInput('android', 'emulator-5554', { action: 'text', text: 'ação' }, { adb: ADB, ...fake }), error => error.code === 'OPERATION_UNSUPPORTED' && /acento/.test(error.details.reason));
  assert.equal(fake.calls.length, 1);
});

test('teclas e limpar campo', async () => {
  const fake = recorder();
  for (const key of ['home', 'back', 'apps', 'enter', 'delete', 'tab', 'escape']) await sendInput('android', 'emulator-5554', { action: 'key', key }, { adb: ADB, ...fake });
  assert.deepEqual(fake.calls.map(call => call.at(-1)), ['KEYCODE_HOME', 'KEYCODE_BACK', 'KEYCODE_APP_SWITCH', 'KEYCODE_ENTER', 'KEYCODE_DEL', 'KEYCODE_TAB', 'KEYCODE_ESCAPE']);
  await assert.rejects(sendInput('android', 'emulator-5554', { action: 'key', key: 'reload' }, { adb: ADB, ...fake }), error => error.code === 'OPERATION_UNSUPPORTED');
  const clear = recorder();
  await sendInput('android', 'emulator-5554', { action: 'clear', length: 12 }, { adb: ADB, ...clear });
  assert.deepEqual(clear.calls[0], shell('keyevent', 'KEYCODE_MOVE_END'));
  assert.deepEqual(clear.calls[1], shell('keyevent', ...Array(16).fill('KEYCODE_DEL')));
  assert.equal(clear.calls.length, 2);
  await assert.rejects(sendInput('android', 'emulator-5554', { action: 'clear' }, { adb: ADB, ...recorder() }), error => error.code === 'ARGUMENT_INVALID');
});

test('limpar campo longo apaga tudo, em lotes de teclas', async () => {
  const fake = recorder();
  await sendInput('android', 'emulator-5554', { action: 'clear', length: 1200 }, { adb: ADB, ...fake });
  const deletes = fake.calls.slice(1).map(call => call.length - 6);
  assert.deepEqual(deletes, [500, 500, 204]);
});

test('iOS e ids inválidos são recusados; desligar emulador e adbRunner montam o argv', async () => {
  await assert.rejects(sendInput('ios', 'SIM-1', { action: 'tap', x: 1, y: 1 }, { adb: ADB, ...recorder() }), error => error.code === 'DEVICE_ACTION_UNAVAILABLE');
  await assert.rejects(sendInput('android', 'a; rm', { action: 'tap', x: 1, y: 1 }, { adb: ADB, ...recorder() }), error => error.code === 'DEVICE_ACTION_UNAVAILABLE');
  const off = recorder();
  await powerOffEmulator('emulator-5554', { adb: ADB, exec: off.exec });
  assert.deepEqual(off.calls, [[ADB, '-s', 'emulator-5554', 'emu', 'kill']]);
  await assert.rejects(powerOffEmulator('R58M123', { adb: ADB, exec: off.exec }), error => error.code === 'DEVICE_ACTION_UNAVAILABLE');
  assert.throws(() => adbRunner('x y'), error => error.code === 'DEVICE_ACTION_UNAVAILABLE');
});

test('o aparelho que responde com erro ao comando de tela é falha de entrada (INPUT_UNSUPPORTED); aparelho sem a ação é outro código', async () => {
  const failing = { exec: async () => 'Error: input failed', sleep: async () => {} };
  await assert.rejects(sendInput('android', 'emulator-5554', { action: 'tap', x: 1, y: 1 }, { adb: ADB, ...failing }), { code: 'INPUT_UNSUPPORTED' });
  await assert.rejects(sendInput('ios', 'SIM-1', { action: 'tap', x: 1, y: 1 }, { adb: ADB, ...failing }), { code: 'DEVICE_ACTION_UNAVAILABLE' });
});
