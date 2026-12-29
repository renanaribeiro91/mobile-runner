import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionDevices } from '../../../../../../src/contexts/sessions/application/run/device/session-devices.mjs';

const entryOf = () => ({ state: { state: 'STARTING' }, controller: new AbortController() });
const intent = { platform: 'android', device: 'avd:Pixel' };

function setup() {
  const sessions = new Map(), off = [], answers = [];
  const devices = { listTargets: async () => [], ensureTarget: () => new Promise(resolve => answers.push(resolve)), shutdownTarget: async (_, id) => { off.push(id); } };
  const service = createSessionDevices({ devices, emulatorDns: async () => [], persistExtra: async (entry, extra) => { entry.state = { ...entry.state, ...extra }; }, phase: async () => {}, prepareControl: () => {}, sessions, whileConnected: async (entry, platform, device, work) => work() });
  const boot = async (name, answer, asked = intent) => {
    const entry = entryOf(); sessions.set(name, entry);
    const taken = service.takeDevice(entry, asked, entry.controller.signal);
    await new Promise(resolve => setImmediate(resolve));
    return { entry, taken, answer: () => { answers.at(-1)(typeof answer === 'function' ? answer() : answer); return taken; } };
  };
  return { service, off, boot };
}

test('parar uma sessão não desliga o emulador que outra ainda está preparando para usar', async () => {
  const { service, off, boot } = setup();
  const first = await boot('a', { id: 'emulator-5554', name: 'Pixel', booted: true });
  await first.answer();
  const second = await boot('b', { id: 'emulator-5554', name: 'Pixel' });
  await service.releaseDevices(first.entry);
  assert.deepEqual(off, []);
  await second.answer();
  await service.releaseDevices(second.entry);
  assert.deepEqual(off, ['emulator-5554'], 'a última sessão desliga o que o Runner ligou');
});

test('o emulador que ficou ligado por causa de outra sessão em preparo desliga se ela falha ou fica com outro aparelho', async () => {
  for (const answer of [() => Promise.reject(Object.assign(new Error(), { code: 'DEVICE_BOOT_FAILED' })), () => ({ id: 'emulator-5556', name: 'Tablet' })]) {
    const { service, off, boot } = setup();
    const first = await boot('a', { id: 'emulator-5554', name: 'Pixel', booted: true });
    await first.answer();
    const second = await boot('b', answer, { ...intent, device: undefined });
    await service.releaseDevices(first.entry);
    assert.deepEqual(off, []);
    await second.answer().catch(() => {});
    assert.deepEqual(off, ['emulator-5554']);
  }
});

test('uma sessão sem aparelho escolhido não desliga o emulador que outra pediu pelo nome e ainda prepara', async () => {
  const { service, off, boot } = setup();
  const first = await boot('a', { id: 'emulator-5554', name: 'Pixel', booted: true }, { ...intent, device: undefined });
  await first.answer();
  const second = await boot('b', { id: 'emulator-5554', name: 'Pixel' });
  await service.releaseDevices(first.entry);
  assert.deepEqual(off, []);
  await second.answer();
});
