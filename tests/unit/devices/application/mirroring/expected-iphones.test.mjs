import assert from 'node:assert/strict';
import test from 'node:test';
import { createExpectedIphones } from '../../../../../src/contexts/devices/application/mirroring/expected-iphones.mjs';

const phone = (id, more = {}) => ({ id, platform: 'ios', name: `iPhone ${id}`, connection: 'wifi', ready: true, ...more });

function page() {
  const told = [], lines = new Map(), connected = new Set();
  const receiver = { name: 'Mobile Runner', watch(name, viewer) { lines.set(name, viewer); if (connected.has(name)) viewer.onOpen(); return { stop: () => lines.delete(name) }; } };
  return { told, lines, connected, expected: createExpectedIphones({ receiver, tell: chosen => told.push(chosen) }) };
}

test('só o iPhone sem cabo é esperado, e só com a página aberta; escolher o computador avisa a janela', () => {
  const { told, lines, expected } = page();
  expected.see([phone('a'), phone('cabo', { connection: 'usb' }), phone('falta', { ready: false }), phone('s23', { platform: 'android' })]);
  assert.equal(lines.size, 0);
  expected.expect(true);
  assert.deepEqual([...lines.keys()], ['iPhone a']);
  lines.get('iPhone a').onOpen();
  assert.deepEqual(told.at(-1), { deviceId: 'a', on: true });
  lines.get('iPhone a').onEnd();
  assert.deepEqual(told.at(-1), { deviceId: 'a', on: false });
  expected.see([phone('a', { connection: 'usb' })]);
  assert.equal(lines.size, 0);
});

test('ao voltar à página, ela sabe quem ainda está ligado e quem saiu; nome trocado é esperado pelo novo', () => {
  const { told, lines, connected, expected } = page();
  connected.add('iPhone a');
  expected.see([phone('a'), phone('b')]);
  expected.expect(true); expected.expect(false);
  assert.equal(lines.size, 0);
  assert.deepEqual(told, [{ deviceId: 'a', on: true }, { deviceId: 'b', on: false }]);
  expected.expect(true);
  expected.see([phone('b', { name: 'Novo' })]);
  assert.deepEqual([...lines.keys()], ['Novo']);
});
