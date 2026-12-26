import test from 'node:test';
import assert from 'node:assert/strict';
import { androidBattery, iosBattery, lowBatteryText } from '../../../../../../src/contexts/devices/domain/control/battery/battery.mjs';
import { createBatteryNotice } from '../../../../../../src/contexts/devices/application/connection/battery-notice.mjs';

test('a bateria é lida do Android e do iPhone, e o que não se sabe não vira número', () => {
  assert.deepEqual(androidBattery('Current Battery Service state:\n  AC powered: false\n  USB powered: true\n  level: 18\n  scale: 100'), { level: 18, charging: true });
  assert.deepEqual(androidBattery('  USB powered: false\n  level: 18'), { level: 18, charging: false });
  assert.equal(androidBattery('error: device offline'), undefined);
  assert.deepEqual(iosBattery({ level: 0.294, state: 1 }), { level: 29, charging: false });
  assert.deepEqual(iosBattery({ level: 0.05, state: 2 }), { level: 5, charging: true });
  assert.equal(iosBattery({ level: -1, state: 0 }), undefined);
});

test('o aviso só existe abaixo de 30% e fora do carregador', () => {
  assert.match(lowBatteryText({ level: 29, charging: false }), /29% de bateria/);
  assert.equal(lowBatteryText({ level: 30, charging: false }), undefined);
  assert.equal(lowBatteryText({ level: 5, charging: true }), undefined);
});

test('a sessão avisa uma vez, tenta de novo quando o celular não respondeu e nunca espera demais', async () => {
  const said = [];
  let answer = () => Promise.reject(new Error('offline'));
  const notice = createBatteryNotice({ read: () => answer(), tell: (id, text) => said.push([id, text]), readMs: 20 });
  await notice.check('s');
  answer = () => new Promise(() => {});
  assert.equal(await notice.of('s'), undefined);
  answer = async () => ({ level: 10, charging: false });
  await notice.check('s'); await notice.check('s');
  assert.equal(said.length, 1);
  assert.equal((await notice.of('s')).warning, said[0][1]);
});
