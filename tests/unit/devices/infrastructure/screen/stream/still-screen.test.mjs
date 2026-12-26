import test from 'node:test';
import assert from 'node:assert/strict';
import { imageSize, startStillScreen } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/still-screen.mjs';

const png = (width, height, fill = 0) => { const data = Buffer.alloc(32, fill); data.writeUInt32BE(0x89504e47, 0); data.writeUInt32BE(width, 16); data.writeUInt32BE(height, 20); return data; };
const jpeg = (width, height, fill = 0) => {
  const frame = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, fill, fill, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0, 0, 0, 0, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9]);
  frame.writeUInt16BE(height, 13); frame.writeUInt16BE(width, 15);
  return frame;
};
const settle = () => new Promise(resolve => setImmediate(resolve));
const run = async (captures, { rounds = 8 } = {}) => {
  const frames = []; const waits = [];
  const queue = [...captures];
  const screen = startStillScreen({ capture: async () => { const next = queue.shift(); if (next === undefined) { screen.stop(); return png(1, 1); } if (next instanceof Error) throw next; return next; }, emit: frame => frames.push(frame), wait: async ms => { waits.push(ms); } });
  for (let round = 0; round < rounds; round++) await settle();
  screen.stop();
  return { frames, waits };
};

test('o tamanho vem do cabeçalho do PNG e do JPEG', () => {
  assert.deepEqual(imageSize(png(1170, 2532)), { width: 1170, height: 2532 });
  assert.deepEqual(imageSize(jpeg(1179, 2556)), { width: 1179, height: 2556 });
  assert.throws(() => imageSize(Buffer.from('nada')), { code: 'SCREENSHOT_FAILED' });
});

test('manda o tamanho uma vez, tocável (o toque espera o controle ficar pronto), e só imagens que mudaram, esperando mais enquanto a tela está parada', async () => {
  const { frames, waits } = await run([jpeg(100, 200, 1), jpeg(100, 200, 1), jpeg(100, 200, 1), jpeg(100, 200, 2)]);
  assert.deepEqual(frames.map(frame => frame.kind), ['meta', 'image', 'image']);
  assert.deepEqual([frames[0].width, frames[0].height, frames[0].interactive], [100, 200, true]);
  assert.deepEqual(waits, [150, 400]);
});

test('girar a tela manda o tamanho de novo', async () => {
  const { frames } = await run([jpeg(100, 200, 1), jpeg(200, 100, 1)]);
  assert.deepEqual(frames.filter(frame => frame.kind === 'meta').map(frame => [frame.width, frame.height]), [[100, 200], [200, 100]]);
});

test('uma espera avisa a janela e continua; falhas seguidas terminam com a causa', async () => {
  const pending = Object.assign(new Error(), { code: 'MIRRORING_NOT_READY', details: { pending: true, reason: 'abra o iPhone Mirroring' } });
  const waiting = await run([pending, pending, jpeg(10, 20)]);
  assert.deepEqual(waiting.frames.map(frame => frame.kind), ['wait', 'wait', 'meta', 'image']);
  assert.equal(waiting.frames[0].text, 'abra o iPhone Mirroring');
  const broken = Object.assign(new Error(), { code: 'SCREENSHOT_FAILED' });
  const failing = await run([broken, broken, broken, jpeg(10, 20)]);
  assert.deepEqual(failing.frames, [{ kind: 'end', reason: 'SCREENSHOT_FAILED', detail: undefined }]);
});

test('tela parada espera até 2,5 s; um toque acorda na hora e volta ao ritmo rápido', async () => {
  const waits = [];
  let release;
  const captured = [];
  const screen = startStillScreen({ capture: async () => { captured.push(1); return jpeg(100, 200, 1); }, emit: () => {},
    wait: ms => { waits.push(ms); return ms < 2500 ? Promise.resolve() : new Promise(resolve => { release = resolve; }); } });
  for (let round = 0; round < 40 && waits.at(-1) !== 2500; round++) await settle();
  assert.deepEqual(waits.slice(0, 5), [150, 400, 800, 1500, 2500]);
  const before = captured.length;
  screen.wake();
  for (let round = 0; round < 20; round++) await settle();
  assert.ok(captured.length > before, 'o toque faz a próxima leitura sem esperar os 2,5 s');
  assert.ok(waits.slice(waits.indexOf(2500) + 1).includes(150), 'e o ritmo rápido recomeça');
  screen.stop(); release?.();
});

test('com o controle desligado a imagem avisa que o toque não é entregue', async () => {
  const frames = [];
  const screen = startStillScreen({ capture: async () => jpeg(100, 200, 1), emit: frame => frames.push(frame), interactive: false, wait: async () => { screen.stop(); } });
  for (let round = 0; round < 4; round++) await settle();
  screen.stop();
  assert.equal(frames.find(frame => frame.kind === 'meta').interactive, false);
});
