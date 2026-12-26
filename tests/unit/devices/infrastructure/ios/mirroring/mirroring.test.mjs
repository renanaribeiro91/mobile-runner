import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fixture } from '../../../../../support/core/helpers.mjs';
import { createDeviceControl } from '../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createMirroring, ocrNodes, visionToPixels } from '../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirroring.mjs';
import { pngSize } from '../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirroring-window.mjs';
import { MIRROR_SOURCE } from '../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirror-source.constants.mjs';
import { ensureHelper, runHelper } from '../../../../../../src/contexts/devices/infrastructure/ios/mirroring/mirroring-helper.mjs';

const SETTINGS = fileURLToPath(new URL('../../../../../fixtures/mirroring/settings.png', import.meta.url));
const WINDOW = { windowId: 77, x: 100, y: 50, w: 390, h: 844 };
const READY = { running: true, window: WINDOW, screenCapture: true, accessibility: true };

/** Answers like mr-mirror for the screen in the fixture (Vision's real boxes for it) and records every command with its stdin. */
function fakeHelper(state = READY, items) {
  const calls = [];
  const read = { width: 780, height: 1688, items: items ?? [
    { text: 'Ajustes', x: 0.0754, y: 0.8909, w: 0.2454, h: 0.0293, confidence: 1 },
    { text: 'Modo Avião', x: 0.0785, y: 0.7134, w: 0.2612, h: 0.0209, confidence: 1 },
    { text: 'Wi-Fi', x: 0.0786, y: 0.5959, w: 0.1226, h: 0.0203, confidence: 0.5 },
  ] };
  const run = async (_binary, args, options = {}) => {
    calls.push({ args, input: options.input });
    if (args[0] === 'state') return state;
    if (args[0] === 'ocr') return read;
    return { ok: true };
  };
  return { calls, run, shoot: (id, file) => copyFile(SETTINGS, file), helper: async () => '/bin/mr-mirror' };
}
const gestures = calls => calls.filter(call => !['state', 'ocr'].includes(call.args[0]));

test('a caixa do Vision (0 a 1, origem embaixo) vira pixels da imagem (origem em cima), com números fixos', () => {
  assert.deepEqual(visionToPixels({ x: 0.1, y: 0.8, w: 0.25, h: 0.05 }, { width: 1000, height: 2000 }), { x: 100, y: 300, w: 250, h: 100 });
  assert.deepEqual(visionToPixels({ x: 0, y: 0, w: 1, h: 1 }, { width: 780, height: 1688 }), { x: 0, y: 0, w: 780, h: 1688 });
  const nodes = ocrNodes({ width: 1000, height: 2000, items: [{ text: ' Entrar ', confidence: 0.987, x: 0.1, y: 0.8, w: 0.25, h: 0.05 }, { text: '  ', x: 0, y: 0, w: 1, h: 1, confidence: 1 }] });
  assert.deepEqual(nodes, [{ role: 'text', name: 'Entrar', rect: { x: 100, y: 300, w: 250, h: 100 }, source: 'ocr', confidence: 0.99, actions: ['tap'] }]);
  assert.deepEqual(pngSize(Buffer.from('89504e470d0a1a0a0000000d49484452000003040000068c', 'hex')), { width: 772, height: 1676 });
});

test('observar: captura a janela, lê o texto e entrega nós ocr em pixels da captura', async () => {
  const fake = fakeHelper();
  const control = createDeviceControl({ native: createMirroring(fake), platform: 'ios' });
  const seen = await control.observe();
  assert.match(seen.text, /^obs 1 · ios · 780x1688 · /);
  assert.match(seen.text, /\[e\d+\] text "Modo Avião" 61,449 204x35 ocr/);
  assert.deepEqual(fake.calls.map(call => call.args[0]), ['state', 'ocr']);
  assert.equal(control.capabilities().state, 'ready');
  const report = control.capabilities().ops;
  assert.equal(report.observe.degraded, true);
  assert.match(report.observe.reason, /OCR/);
  assert.equal(report.navigate.via, null);
  assert.equal(report.type.degraded, true);
  assert.match(report.type.reason, /unicode/);
});

test('tocar converte pixels da captura em pontos da tela do Mac pela janela e pela escala; toque longo, texto e teclas vão ao programa de apoio', async () => {
  const fake = fakeHelper();
  const control = createDeviceControl({ native: createMirroring(fake), platform: 'ios', sleep: async () => {} });
  const seen = await control.observe();
  const ref = seen.text.match(/\[(e\d+)\] text "Modo Avião"/)[1];
  await control.send('tap', { ref, check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['click', '181.5', '283.5', '0']);
  await control.send('tap', { at: { x: 780, y: 1688 }, check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['click', '490', '894', '0']);
  await control.send('long_press', { at: { x: 0, y: 0 }, durationMs: 700, check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['click', '100', '50', '700']);
  await control.send('type', { text: 'Olá ação', check: false });
  assert.deepEqual(gestures(fake.calls).at(-1), { args: ['text'], input: 'Olá ação' });
  await control.send('press', { key: 'home', check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['key', 'home']);
  await control.send('press', { key: 'enter', check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['key', 'enter']);
  await assert.rejects(control.send('press', { key: 'back', check: false }), error => error.code === 'OPERATION_UNSUPPORTED' && /voltar e volume não existem/.test(error.details.reason));
  await assert.rejects(control.send('navigate', { url: 'https://x.test' }), error => error.code === 'OPERATION_UNSUPPORTED' && /endereço/.test(error.details.reason));
});

test('rolar usa a roda do mouse no sentido do que se quer ver; deslizar e arrastar usam o dedo; limpar seleciona tudo e apaga', async () => {
  const fake = fakeHelper();
  const control = createDeviceControl({ native: createMirroring(fake), platform: 'ios', sleep: async () => {} });
  const seen = await control.observe();
  await control.send('scroll', { direction: 'down', amount: 0.5, check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['scroll', '295', '472', '-422', '0'], 'ver o que está abaixo empurra o conteúdo para cima');
  await control.send('scroll', { direction: 'up', amount: 0.25, check: false });
  assert.deepEqual(gestures(fake.calls).at(-1).args, ['scroll', '295', '472', '211', '0']);
  await control.send('swipe', { direction: 'left', check: false });
  const drag = gestures(fake.calls).at(-1).args;
  assert.equal(drag[0], 'drag'); assert.ok(Number(drag[1]) > Number(drag[3]), 'dedo para a esquerda no deslizar para a esquerda');
  assert.equal(drag.at(-1), '250');
  const ref = seen.text.match(/\[(e\d+)\] text "Wi-Fi"/)[1];
  await control.send('clear', { ref, check: false });
  assert.deepEqual(gestures(fake.calls).slice(-3).map(call => call.args.join(' ')), [gestures(fake.calls).at(-3).args.join(' '), 'key selectall', 'key delete']);
  assert.equal(gestures(fake.calls).at(-3).args[0], 'click');
});

test('sem janela, sem permissão ou com o iPhone sem mostrar a tela o motivo diz o que fazer, e o estado vira blocked', async () => {
  const closed = createDeviceControl({ native: createMirroring(fakeHelper({ running: false, window: null, screenCapture: true, accessibility: true })), platform: 'ios' });
  await assert.rejects(closed.observe(), error => error.code === 'MIRRORING_NOT_READY' || /abra o app iPhone Mirroring/.test(error.details?.reason ?? ''));
  const hidden = createMirroring(fakeHelper({ running: true, window: null, screenCapture: true, accessibility: true }));
  assert.equal(await hidden.probe(), 'blocked');
  assert.match(hidden.reason(), /janela do iPhone Mirroring visível/);
  const noPermission = createMirroring(fakeHelper({ ...READY, screenCapture: false }));
  await assert.rejects(noPermission.observe(), error => error.code === 'MIRRORING_PERMISSION_MISSING' && /Gravação de Tela/.test(error.details.reason));
  const locked = createMirroring(fakeHelper(READY, [{ text: 'iPhone Locked', x: 0.1, y: 0.5, w: 0.5, h: 0.05, confidence: 1 }]));
  await assert.rejects(locked.observe(), error => error.code === 'MIRRORING_NOT_READY' && /com a tela bloqueada/.test(error.details.reason));
  assert.equal(locked.state(), 'blocked');
  assert.equal(createMirroring(fakeHelper()).state(), 'preparing');
});

test('o programa de apoio compila de verdade no dataDir, lê o texto de uma imagem com o Vision e responde o estado do iPhone Mirroring', { timeout: 300000 }, async t => {
  if (process.platform !== 'darwin') { t.skip('só no macOS'); return; }
  const root = await fixture(t);
  const binary = await ensureHelper({ root });
  assert.match(binary, /mr-mirror$/);
  assert.equal(await ensureHelper({ root }), binary, 'o segundo pedido reaproveita o programa compilado');
  const read = await runHelper(binary, ['ocr', SETTINGS]);
  assert.deepEqual({ width: read.width, height: read.height }, { width: 780, height: 1688 });
  const texts = read.items.map(item => item.text);
  assert.deepEqual(texts.sort(), ['Ajustes', 'Bluetooth', 'Modo Avião', 'Wi-Fi']);
  const nodes = ocrNodes(read);
  const settings = nodes.find(node => node.name === 'Ajustes');
  assert.ok(settings.rect.x > 40 && settings.rect.x < 80 && settings.rect.y > 100 && settings.rect.y < 170, `caixa de "Ajustes" em pixels: ${JSON.stringify(settings.rect)}`);
  const state = await runHelper(binary, ['state']);
  assert.equal(typeof state.running, 'boolean');
  assert.equal(typeof state.screenCapture, 'boolean');
  assert.ok(!/SkyLight|CGSEvent|_CGS/.test(MIRROR_SOURCE), 'só API pública do Quartz');
});

test('o compilador do programa de apoio que passa do prazo falha dizendo o que fazer, e o prazo padrão é de 3 minutos, folgado sobre a medição de ~5 s', { skip: process.platform !== 'darwin' && 'só no macOS' }, async t => {
  const root = await fixture(t);
  let seen;
  await assert.rejects(ensureHelper({ root, source: 'x', compile: async (_swiftc, _args, timeout) => { seen = timeout; throw Object.assign(new Error('killed'), { killed: true }); } }), { code: 'MIRRORING_HELPER_FAILED' });
  assert.equal(seen, 180000);
  await assert.rejects(ensureHelper({ root, source: 'x', compileMs: 123, compile: async (_swiftc, _args, timeout) => { assert.equal(timeout, 123); throw Object.assign(new Error('killed'), { killed: true }); } }),
    error => { assert.equal(error.code, 'MIRRORING_HELPER_FAILED'); assert.match(error.details.reason, /feche o Xcode/); return true; });
});

test('dois celulares que pedem o programa de apoio ao mesmo tempo compilam uma vez só e os dois recebem o programa', async t => {
  if (process.platform !== 'darwin') { t.skip('só no macOS'); return; }
  const root = await fixture(t);
  let compiles = 0;
  const compile = async (_swiftc, args) => { compiles += 1; await new Promise(resolve => setTimeout(resolve, 30)); await writeFile(args[args.indexOf('-o') + 1], 'programa'); };
  const [first, second] = await Promise.all([ensureHelper({ root, source: 'y', compile }), ensureHelper({ root, source: 'y', compile })]);
  assert.equal(first, second);
  assert.equal(compiles, 1);
});
