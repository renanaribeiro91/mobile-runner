import assert from 'node:assert/strict';
import test from 'node:test';
import { onDevice } from '../../../../../../src/contexts/devices/domain/screen/picture/picture-point.mjs';
import { controlMayOpen, controlReady } from '../../../../../../src/contexts/devices/domain/identity/state/device-states.mjs';
import { lostFrame, retryIn } from '../../../../../../src/contexts/devices/domain/screen/picture/picture-retries.mjs';

test('o toque dado na imagem do cabo cai no mesmo lugar da tela do aparelho', () => {
  const picture = { width: 500, height: 1000 }, screen = { width: 1000, height: 2000 };
  assert.deepEqual(onDevice({ at: { x: 10, y: 20 }, to: { x: 30, y: 40 }, path: [{ x: 10, y: 20, t: 0 }, { x: 30, y: 40, t: 90 }], ms: 5 }, picture, screen),
    { at: { x: 20, y: 40 }, to: { x: 60, y: 80 }, path: [{ x: 20, y: 40, t: 0 }, { x: 60, y: 80, t: 90 }], ms: 5 });
  const same = { at: { x: 1, y: 2 } };
  assert.equal(onDevice(same, screen, screen), same);
});

test('o controle só mostra a tela quando é o do próprio aparelho, e iPhone bloqueado ainda vai abrir', () => {
  assert.equal(controlReady({ state: 'ready', mode: 'wda' }), true);
  assert.equal(controlReady({ state: 'ready', mode: 'mirroring' }), false);
  assert.equal(controlReady(undefined), false);
  for (const control of [undefined, { state: 'preparing' }, { state: 'blocked', code: 'IOS_DEVICE_LOCKED' }]) assert.equal(controlMayOpen(control), true);
  assert.equal(controlMayOpen({ state: 'blocked', code: 'WDA_NO_SIGNING_TEAM' }), false);
});

test('a imagem que cai volta sozinha: a causa só aparece quando se repete, e a espera cresce até um limite', () => {
  assert.deepEqual(lostFrame(1, { reason: 'DEVICE_UNREACHABLE' }), { kind: 'lost' });
  assert.ok(lostFrame(3, { reason: 'DEVICE_UNREACHABLE' }).text);
  assert.ok(lostFrame(1, { reason: 'IPHONE_CABLE_PERMISSION' }).text);
  assert.ok(retryIn(1) < retryIn(3));
  assert.equal(retryIn(50), retryIn(60));
});
