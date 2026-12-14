import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorApp } from '../../src/infrastructure/native/app-monitor.mjs';
import { appStatus } from '../../src/infrastructure/native/devices.mjs';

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

const iphone = 'iphone:CORE-1';
const listed = tunnelState => async () => ({ devices: [{ identifier: 'CORE-1', connectionProperties: { tunnelState } }] });

test('a mesma regra em iPhone, Simulador e Android: aparelho inalcançável é "DEVICE_LOST", app parado é "CLOSED", nada perguntado é indefinido', async () => {
  const open = async () => true, closed = async () => false;
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: listed('connected'), running: open }), 'OPEN');
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: listed('disconnected'), running: closed }), 'CLOSED');
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: listed('unavailable'), running: open }), 'DEVICE_LOST');
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: async () => ({ devices: [] }), running: open }), 'DEVICE_LOST');
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: async () => { throw new Error('devicectl'); }, running: open }), undefined);
  assert.equal(await appStatus('ios', iphone, 'a.b', { ctl: listed('connected'), running: async () => undefined }), undefined);
  const sims = state => async () => JSON.stringify({ devices: { 'iOS-27': [{ udid: 'SIM-1', state }] } });
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: sims('Booted'), running: closed }), 'CLOSED');
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: sims('Shutdown'), running: open }), 'DEVICE_LOST');
  assert.equal(await appStatus('ios', 'SIM-1', 'a.b', { read: async () => 'não é json', running: open }), undefined);
});

test('o estado do Simulador pergunta só pelo aparelho da sessão, não pela lista inteira', async () => {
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
