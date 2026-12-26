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
