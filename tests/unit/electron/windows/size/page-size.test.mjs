import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { pageSizeOf, restorePageSize, showPageAt } from '../../../../../electron/windows/size/page-size.mjs';

function fakeWindow(content = [1280, 828]) {
  const sent = [];
  const window = Object.assign(new EventEmitter(), { content, isDestroyed: () => false, getContentSize: () => window.content,
    webContents: { debugger: { isAttached: () => true, sendCommand: async (method, params) => { sent.push([method, params]); } } } });
  return { window, sent, metrics: () => sent.filter(([method]) => method === 'Emulation.setDeviceMetricsOverride').map(([, params]) => params) };
}
const phone = { width: 402, height: 874, deviceScaleFactor: 3, mobile: true, touch: true, userAgent: 'iPhone', scale: 1, fit: true };
const settled = () => new Promise(resolve => setTimeout(resolve, 140));

test('o celular em pé se diz em pé, e girado se diz deitado; no tamanho livre a orientação é a da tela', async () => {
  const { window, metrics } = fakeWindow();
  await showPageAt(window, phone);
  await showPageAt(window, { ...phone, width: 874, height: 402 });
  await showPageAt(window, { ...phone, mobile: false });
  assert.deepEqual(metrics().map(item => item.screenOrientation), [{ type: 'portraitPrimary', angle: 0 }, { type: 'landscapePrimary', angle: 90 }, undefined]);
});

test('Ajustar calcula o zoom pela janela, nunca passa de 100% e acompanha a janela redimensionada uma vez só', async () => {
  const { window, metrics } = fakeWindow();
  assert.equal((await showPageAt(window, phone)).scale, 828 / 874);
  assert.equal((await showPageAt(window, { ...phone, width: 600, height: 400 })).scale, 1);
  await showPageAt(window, phone);
  const before = metrics().length;
  window.content = [700, 437];
  for (let step = 0; step < 20; step++) window.emit('resize');
  await settled();
  assert.equal(metrics().length, before + 1);
  assert.equal(metrics().at(-1).scale, 0.5);
});

test('com zoom fixo, redimensionar a janela não muda nada; restaurar esquece o tamanho', async () => {
  const { window, sent } = fakeWindow();
  await showPageAt(window, { ...phone, fit: false, scale: 0.75 });
  let count = sent.length;
  window.emit('resize'); await settled();
  assert.equal(sent.length, count);
  await showPageAt(window, phone); await showPageAt(window);
  assert.deepEqual(sent.slice(-3), [['Emulation.clearDeviceMetricsOverride', {}], ['Emulation.setTouchEmulationEnabled', { enabled: false }], ['Emulation.setUserAgentOverride', { userAgent: '' }]]);
  count = sent.length;
  window.emit('resize'); await settled(); await restorePageSize(window);
  assert.equal(sent.length, count);
  assert.equal(pageSizeOf(window), null);
});

test('religado o depurador, o tamanho escolhido volta inteiro', async () => {
  const { window, sent } = fakeWindow();
  await showPageAt(window, phone);
  sent.length = 0;
  await restorePageSize(window);
  assert.deepEqual(sent.map(([method]) => method), ['Emulation.setDeviceMetricsOverride', 'Emulation.setTouchEmulationEnabled', 'Emulation.setUserAgentOverride']);
  assert.equal(pageSizeOf(window).width, 402);
});
