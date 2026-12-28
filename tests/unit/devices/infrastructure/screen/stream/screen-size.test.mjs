import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { startScreenStream, videoSize } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/screen-stream.mjs';

test('o vídeo guarda a proporção da tela e nunca pede lado ímpar', () => {
  assert.deepEqual(videoSize({ width: 1080, height: 2400 }), { width: 1080, height: 2400 });
  assert.deepEqual(videoSize({ width: 1080, height: 2400 }, 1920), { width: 864, height: 1920 });
  assert.deepEqual(videoSize({ width: 1440, height: 3120 }, 1280), { width: 590, height: 1280 });
});

test('um celular que recusa o tamanho cheio da tela recebe o próximo, sem mostrar a recusa como vídeo, e a próxima vez já começa certa', async () => {
  const asked = [], frames = [];
  const deps = { tool: async () => 'adb', exec: async () => 'Physical size: 1080x2400', start: (_adb, args) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill() {} }), size = args[args.indexOf('--size') + 1];
    asked.push(size);
    setImmediate(() => { if (size === '1080x2400') { child.stdout.emit('data', Buffer.from('ERROR: unable to configure')); child.emit('close', 1); } else child.stdout.emit('data', Buffer.from([0, 0, 0, 1, 0x67])); });
    return child;
  } };
  const open = async () => { frames.length = 0; const stream = await startScreenStream('android', 'celular1', frame => frames.push(frame), deps); await new Promise(resolve => setTimeout(resolve, 30)); stream.stop(); };
  await open();
  assert.deepEqual(asked, ['1080x2400', '864x1920']);
  assert.deepEqual(frames.map(frame => frame.kind), ['meta', 'meta', 'h264']);
  assert.deepEqual(frames[1].video, { width: 864, height: 1920 });
  await open();
  assert.deepEqual(asked.slice(2), ['864x1920']);
});

test('o celular já visto abre o vídeo sem esperar o tamanho da tela; se ele mudou, o vídeo recomeça no certo', async () => {
  const asked = [], sizes = []; let answer = () => {}, now = '1080x2400';
  const deps = { tool: async () => 'adb', exec: async (_adb, args) => args.includes('wm') ? (asked.length ? new Promise(resolve => { answer = () => resolve(`Physical size: ${now}`); }) : `Physical size: ${now}`) : 'List of devices attached\n', start: (_adb, args) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), kill() { setImmediate(() => child.emit('close')); } });
    asked.push(args[args.indexOf('--size') + 1]);
    return child;
  } };
  const open = () => startScreenStream('android', 'celular2', frame => { if (frame.kind === 'meta') sizes.push(frame.height); }, deps);
  (await open()).stop();
  const same = await open();
  assert.deepEqual(asked, ['1080x2400', '1080x2400'], 'pediu o vídeo antes de saber o tamanho');
  answer(); await new Promise(resolve => setTimeout(resolve, 20)); same.stop();
  assert.equal(sizes.length, 2, 'o mesmo tamanho não recomeça nada');
  now = '720x1600';
  const changed = await open();
  answer();
  for (let left = 200; left && asked.length < 4; left--) await new Promise(resolve => setTimeout(resolve, 10));
  changed.stop();
  assert.equal(asked[3], '720x1600');
  assert.equal(sizes.at(-1), 1600);
});
