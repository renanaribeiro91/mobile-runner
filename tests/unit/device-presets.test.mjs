import test from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_PRESETS, viewportOf } from '../../src/contexts/devices/domain/device-presets.mjs';
import { createWebOps } from '../../src/contexts/devices/infrastructure/web/ops-web.mjs';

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

test('environment.viewport emula medidas, toque e user agent e o reset desfaz', async () => {
  const calls = [];
  const ops = createWebOps({ command: async (method, params) => { calls.push([method, params]); return {}; } });
  const shown = await ops['environment.viewport'].run({ preset: 'iphone-17', scale: 0.5 });
  assert.deepEqual(shown, { width: 402, height: 874, deviceScaleFactor: 3, mobile: true, touch: true, scale: 0.5 });
  assert.deepEqual(calls.map(call => call[0]).sort(), ['Emulation.setDeviceMetricsOverride', 'Emulation.setTouchEmulationEnabled', 'Emulation.setUserAgentOverride']);
  assert.deepEqual(calls.find(call => call[0] === 'Emulation.setDeviceMetricsOverride')[1], { width: 402, height: 874, deviceScaleFactor: 3, mobile: true, scale: 0.5 });
  calls.length = 0;
  await ops['environment.viewport_reset'].run();
  assert.deepEqual(calls.map(call => call[0]).sort(), ['Emulation.clearDeviceMetricsOverride', 'Emulation.setTouchEmulationEnabled', 'Emulation.setUserAgentOverride']);
  assert.deepEqual(calls.find(call => call[0] === 'Emulation.setUserAgentOverride')[1], { userAgent: '' });
});

test('fit calcula o zoom pela janela do navegador e nunca passa de 100%', async () => {
  const sent = [];
  const ops = createWebOps({ command: async (method, params) => { sent.push([method, params]); return method === 'Runner.contentSize' ? { width: 1280, height: 828 } : {}; } });
  assert.equal((await ops['environment.viewport'].run({ preset: 'iphone-17', fit: true })).scale, 828 / 874);
  assert.equal((await ops['environment.viewport'].run({ width: 600, height: 400, fit: true })).scale, 1);
});
