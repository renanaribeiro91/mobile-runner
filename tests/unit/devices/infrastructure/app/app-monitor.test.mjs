import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorApp } from '../../../../../src/contexts/devices/infrastructure/app/app-monitor.mjs';
import { appStatus } from '../../../../../src/contexts/devices/infrastructure/app/app-launch.mjs';

const wait = () => new Promise(resolve => setImmediate(resolve));

async function watch(readings, { confirmations = 2 } = {}) {
  const changes = [];
  let index = 0, active = true;
  const monitor = monitorApp({ probe: async () => { const reading = readings[index++]; if (index >= readings.length) active = false; return reading; },
    onChange: status => changes.push(status), active: () => active, confirmations, sleep: async () => { await wait(); } });
  for (let turn = 0; turn < readings.length + 3; turn++) await wait();
  monitor.stop();
  return changes;
}

test('o monitor só avisa quando a mudança se confirma; leitura que não veio nunca muda nada', async () => {
  assert.deepEqual(await watch(['OPEN', 'CLOSED', 'OPEN', 'CLOSED']), []);
  assert.deepEqual(await watch(['CLOSED', undefined, 'CLOSED', 'CLOSED']), ['CLOSED']);
  assert.deepEqual(await watch(['CLOSED', 'CLOSED', 'CLOSED', 'OPEN', 'OPEN']), ['CLOSED', 'OPEN']);
  assert.deepEqual(await watch(['DEVICE_LOST', 'DEVICE_LOST']), ['DEVICE_LOST']);
});

test('o monitor para quando a sessão deixa de rodar e quando é parado', async () => {
  let probes = 0, active = true;
  const monitor = monitorApp({ probe: async () => { probes++; return 'OPEN'; }, onChange() {}, active: () => active, sleep: async () => { await wait(); } });
  await wait(); await wait();
  active = false; await wait(); await wait();
  const seen = probes;
  await wait(); await wait();
  assert.equal(probes, seen);
  monitor.stop();
});

test('a mesma regra em iPhone, Simulador e Android: aparelho inalcançável é "DEVICE_LOST", app parado é "CLOSED", nada perguntado é indefinido', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  const open = async () => true, closed = async () => false;
  const sims = state => async () => JSON.stringify({ devices: { 'iOS-27': [{ udid: 'SIM-1', state }] } });
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: sims('Booted'), running: closed }), 'CLOSED');
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: sims('Shutdown'), running: open }), 'DEVICE_LOST');
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: async () => 'não é json', running: open }), undefined);
});

test('o estado do Simulador pergunta só pelo aparelho da sessão, não pela lista inteira', { skip: process.platform !== 'darwin' && 'só no macOS' }, async () => {
  let asked;
  await appStatus('ios', 'SIM-1', 'a.b', { read: async (_tool, args) => { asked = args; return JSON.stringify({ devices: {} }); }, running: async () => true });
  assert.ok(asked.includes('SIM-1'));
});

test('sem mudança o monitor pergunta cada vez mais devagar, até 2 vezes o ritmo base, e volta ao base quando algo difere', async () => {
  const pauses = [];
  const readings = ['OPEN', 'OPEN', 'OPEN', 'OPEN', 'OPEN', 'CLOSED', 'CLOSED'];
  let index = 0, active = true;
  const monitor = monitorApp({ probe: async () => { const reading = readings[index++]; if (index >= readings.length) active = false; return reading; }, onChange() {}, active: () => active, intervalMs: 100,
    sleep: async ms => { pauses.push(ms); await wait(); } });
  for (let turn = 0; turn < 20; turn++) await wait();
  monitor.stop();
  assert.deepEqual(pauses.slice(0, 7), [100, 150, 200, 200, 200, 200, 100]);
});

test('an iPhone app reading is one CoreDevice call, asks where the app lives once and never overlaps', async () => {
  const { physicalAppStatus } = await import('../../../../../src/contexts/devices/infrastructure/ios/device/app/iphone-app.mjs');
  const calls = [];
  let busy = 0, peak = 0;
  const ctl = async args => {
    calls.push(args[1] === 'devices' ? 'list' : args[2]); busy += 1; peak = Math.max(peak, busy);
    await new Promise(resolve => setTimeout(resolve, 5)); busy -= 1;
    if (args[2] === 'apps') return { apps: [{ url: 'file:///private/App.app/' }] };
    return { runningProcesses: [{ executable: 'file:///private/App.app/App' }] };
  };
  const device = 'iphone:AAAA-1';
  const [first, second] = await Promise.all([physicalAppStatus(device, 'com.acme.once', ctl), physicalAppStatus(device, 'com.acme.once', ctl)]);
  assert.deepEqual([first, second], ['OPEN', 'OPEN']);
  assert.equal(peak, 1);
  calls.length = 0;
  assert.equal(await physicalAppStatus(device, 'com.acme.once', ctl), 'OPEN');
  assert.deepEqual(calls, ['processes']);
});

test('an iPhone reading that fails asks reachability: unreachable is DEVICE_LOST, a silent call is no change', async () => {
  const { physicalAppStatus } = await import('../../../../../src/contexts/devices/infrastructure/ios/device/app/iphone-app.mjs');
  const failing = listing => async args => { if (args[1] === 'devices') return listing; throw new Error('busy'); };
  assert.equal(await physicalAppStatus('iphone:BBBB-2', 'com.acme.lost', failing({ devices: [{ identifier: 'BBBB-2', connectionProperties: { tunnelState: 'unavailable' } }] })), 'DEVICE_LOST');
  assert.equal(await physicalAppStatus('iphone:BBBB-2', 'com.acme.lost', failing({ devices: [{ identifier: 'BBBB-2', connectionProperties: { tunnelState: 'connected' } }] })), undefined);
});

test('an iPhone app reinstalled in a new container reads OPEN, not the old container CLOSED', async () => {
  const { physicalAppStatus } = await import('../../../../../src/contexts/devices/infrastructure/ios/device/app/iphone-app.mjs');
  let container = 'OLD';
  const ctl = async args => args[2] === 'apps'
    ? { apps: [{ url: `file:///private/var/containers/Bundle/Application/${container}/App.app/` }] }
    : { runningProcesses: [{ executable: `file:///private/var/containers/Bundle/Application/${container}/App.app/App` }] };
  assert.equal(await physicalAppStatus('iphone:DDDD-4', 'com.acme.reinstalled', ctl), 'OPEN');
  container = 'NEW';
  assert.equal(await physicalAppStatus('iphone:DDDD-4', 'com.acme.reinstalled', ctl), 'OPEN');
});

test('an iPhone whose processes do not include the app reads CLOSED', async () => {
  const { physicalAppStatus } = await import('../../../../../src/contexts/devices/infrastructure/ios/device/app/iphone-app.mjs');
  const ctl = async args => args[2] === 'apps' ? { apps: [{ url: 'file:///private/Gone.app/' }] } : { runningProcesses: [{ executable: 'file:///other' }] };
  assert.equal(await physicalAppStatus('iphone:CCCC-3', 'com.acme.gone', ctl), 'CLOSED');
});
