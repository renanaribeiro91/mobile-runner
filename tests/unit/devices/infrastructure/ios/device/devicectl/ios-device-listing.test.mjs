import test from 'node:test';
import assert from 'node:assert/strict';
import { physicalIosTargets } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { stillRunning } from '../../../../../../../src/contexts/devices/infrastructure/app/app-status.mjs';

const ID = '64A96948-C9D6-5972-8162-3C38F2C44B98';
const phone = { identifier: ID, hardwareProperties: { platform: 'iOS', reality: 'physical' }, connectionProperties: { pairingState: 'paired', transportType: 'wired', tunnelState: 'connected' }, deviceProperties: { name: 'iPhone de teste' } };
const failing = message => async () => { throw Object.assign(new Error('Command failed'), { stdout: message }); };

test('a listagem do iPhone que falha só vira "nenhum iPhone" para o seletor; ao pedir um iPhone ela diz a causa', async () => {
  assert.deepEqual(await physicalIosTargets({ ctl: failing('qualquer falha') }), []);
  await assert.rejects(physicalIosTargets({ strict: true, ctl: failing('ERROR: The device is locked.') }), { code: 'IOS_DEVICE_LOCKED' });
  await assert.rejects(physicalIosTargets({ strict: true, ctl: failing('ERROR: coreservicesd did not respond') }), { code: 'IOS_DEVICES_UNREADABLE' });
  const listed = await physicalIosTargets({ strict: true, ctl: async () => ({ devices: [phone] }) });
  assert.deepEqual(listed.map(item => [item.id, item.state, item.physical]), [[`iphone:${ID}`, 'ATTACHED', true]]);
  assert.deepEqual([listed[0].name, listed[0].connection], ['iPhone de teste', 'usb']);
  const idle = { ...phone, connectionProperties: { pairingState: 'paired', tunnelState: 'disconnected' } };
  const [found] = await physicalIosTargets({ ctl: async () => ({ devices: [idle] }) });
  assert.deepEqual([found.name, found.state, found.connection], ['iPhone de teste', 'DISCONNECTED', undefined]);
  const wifi = { ...phone, connectionProperties: { pairingState: 'paired', tunnelState: 'connected', transportType: 'localNetwork' } };
  assert.deepEqual(Object.values((({ name, connection }) => ({ name, connection }))((await physicalIosTargets({ ctl: async () => ({ devices: [wifi] }) }))[0])), ['iPhone de teste', 'wifi']);
});

test('o app só "fechou" no iPhone quando o devicectl respondeu; erro do devicectl é desconhecido, não fechado', async () => {
  const device = `iphone:${ID}`;
  const answer = processes => async args => args.includes('apps') ? { apps: [{ url: 'file:///private/var/App.app/' }] } : { runningProcesses: processes };
  assert.equal(await stillRunning('ios', device, 'com.x.app', answer([{ executable: 'file:///private/var/App.app/App', processIdentifier: 7 }])), true);
  assert.equal(await stillRunning('ios', device, 'com.x.app', answer([])), false);
  assert.equal(await stillRunning('ios', device, 'com.x.app', failing('ERROR: timed out')), undefined);
});

test('túnel inalcançável vira UNAVAILABLE, sem transporte é DISCONNECTED e iPhone no cabo ou no Wi-Fi com túnel ocioso é ATTACHED', async () => {
  const base = { identifier: '00000000-0000-0000-0000-000000000001', hardwareProperties: { platform: 'iOS', reality: 'physical' }, deviceProperties: { name: 'iPhone' } };
  const of = tunnelState => ({ ...base, connectionProperties: { pairingState: 'paired', tunnelState } });
  assert.equal((await physicalIosTargets({ ctl: async () => ({ devices: [of('unavailable')] }) }))[0].state, 'UNAVAILABLE');
  assert.equal((await physicalIosTargets({ ctl: async () => ({ devices: [of('disconnected')] }) }))[0].state, 'DISCONNECTED');
  const wired = tunnelState => ({ ...base, connectionProperties: { pairingState: 'paired', tunnelState, transportType: 'wired' } });
  assert.equal((await physicalIosTargets({ ctl: async () => ({ devices: [wired('disconnected')] }) }))[0].state, 'ATTACHED');
  assert.equal((await physicalIosTargets({ ctl: async () => ({ devices: [wired('unavailable')] }) }))[0].state, 'UNAVAILABLE');
});

test('iPhone que a Apple lista sem dizer que é físico (Xcode recém-atualizado, antes da primeira conexão) aparece; simulador não', async () => {
  const fresh = { ...phone, hardwareProperties: { platform: 'iOS' }, connectionProperties: { pairingState: 'paired', transportType: 'localNetwork', tunnelState: 'disconnected' } };
  const simulator = { ...fresh, hardwareProperties: { platform: 'iOS', reality: 'simulated' } };
  const listed = await physicalIosTargets({ strict: true, ctl: async () => ({ devices: [simulator, fresh] }) });
  assert.deepEqual(listed.map(item => [item.name, item.state, item.connection]), [['iPhone de teste', 'ATTACHED', 'wifi']]);
});
