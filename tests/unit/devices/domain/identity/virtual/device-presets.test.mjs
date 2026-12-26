import test from 'node:test';
import assert from 'node:assert/strict';
import { viewportOf } from '../../../../../../src/contexts/devices/domain/identity/virtual/device-presets.mjs';
import { DEVICE_PRESETS } from '../../../../../../src/contexts/devices/domain/identity/virtual/device-presets.constants.mjs';
import { createWebOps } from '../../../../../../src/contexts/devices/infrastructure/web/operations/ops-web.mjs';

test('o catálogo tem ids únicos e valores utilizáveis', () => {
  assert.equal(new Set(DEVICE_PRESETS.map(item => item.id)).size, DEVICE_PRESETS.length);
  for (const item of DEVICE_PRESETS) {
    assert.match(item.id, /^[a-z0-9-]{2,40}$/);
    assert.ok(item.width >= 200 && item.height >= 200 && item.dpr >= 1 && item.userAgent.length > 20, item.id);
  }
  assert.deepEqual(DEVICE_PRESETS.find(item => item.id === 'iphone-17'), { id: 'iphone-17', name: 'iPhone 17', group: 'iPhone', width: 402, height: 874, dpr: 3, mobile: true, touch: true, userAgent: DEVICE_PRESETS.find(item => item.id === 'iphone-17').userAgent });
});

test('viewportOf usa o aparelho e deixa o que a pessoa disse valer por cima', () => {
  assert.deepEqual(viewportOf({ preset: 'iphone-se' }), { width: 375, height: 667, deviceScaleFactor: 2, mobile: true, touch: true, userAgent: DEVICE_PRESETS.find(item => item.id === 'iphone-se').userAgent, scale: 1 });
  assert.equal(viewportOf({ preset: 'iphone-se', width: 500 }).width, 500);
  assert.deepEqual(viewportOf({ width: 800, height: 600 }), { width: 800, height: 600, deviceScaleFactor: 1, mobile: false, touch: false, userAgent: undefined, scale: 1 });
  assert.throws(() => viewportOf({ preset: 'nao-existe' }), { code: 'ARGUMENT_INVALID' });
  assert.throws(() => viewportOf({ width: 800 }), { code: 'ARGUMENT_INVALID' });
});

test('environment.viewport pede à janela o tamanho do aparelho e o reset volta ao da janela', async () => {
  const calls = [];
  const ops = createWebOps({ command: async (method, params) => { calls.push([method, params]); return { scale: 0.5 }; } });
  const shown = await ops['environment.viewport'].run({ preset: 'iphone-17', fit: true });
  assert.deepEqual(shown, { width: 402, height: 874, deviceScaleFactor: 3, mobile: true, touch: true, scale: 0.5 });
  await ops['environment.viewport_reset'].run();
  assert.deepEqual(calls, [['Runner.showPageAt', { ...viewportOf({ preset: 'iphone-17' }), fit: true }], ['Runner.showPageAt', undefined]]);
});
