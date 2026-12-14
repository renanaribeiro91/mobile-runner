import test from 'node:test';
import assert from 'node:assert/strict';
import { startSimulatorView } from '../../src/infrastructure/native/devices.mjs';

const UDID = 'A1B2C3D4-0000-4000-8000-000000000001';
const png = (width, height) => { const bytes = Buffer.alloc(64); bytes.writeUInt32BE(width, 16); bytes.writeUInt32BE(height, 20); return bytes; };

test('o Simulador entrega o tamanho uma vez e uma imagem a cada captura, sem controle', async () => {
  const frames = [];
  let taken = 0;
  let view;
  view = await startSimulatorView(UDID, frame => frames.push(frame), { capture: async () => { taken += 1; if (taken === 3) view?.stop(); return png(1170, 2532); }, wait: async () => {}, intervalMs: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(frames[0], { kind: 'meta', width: 1170, height: 2532, interactive: false });
  assert.deepEqual(frames.slice(1).map(frame => frame.kind), ['image', 'image']);
});

test('três capturas seguidas que falham encerram a tela com o motivo', async () => {
  const frames = [];
  await startSimulatorView(UDID, frame => frames.push(frame), { capture: async () => { throw new Error('gone'); }, wait: async () => {}, intervalMs: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(frames, [{ kind: 'end', reason: 'SCREEN_STREAM_FAILED' }]);
});

test('o iPhone físico não transmite sem sessão', async () => {
  await assert.rejects(startSimulatorView('iphone:00008110-AAAA', () => {}), { code: 'SCREENSHOT_FAILED' });
});

test('só a primeira captura é PNG (dá o tamanho); as seguintes são JPEG', async () => {
  const types = [];
  let view;
  view = await startSimulatorView(UDID, () => {}, { capture: async (_platform, _device, type) => { types.push(type); if (types.length === 3) view?.stop(); return png(1170, 2532); }, wait: async () => {}, intervalMs: 0 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(types, [undefined, 'jpeg', 'jpeg']);
});
