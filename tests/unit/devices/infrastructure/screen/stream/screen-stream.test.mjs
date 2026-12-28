import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { startScreenStream } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { picture, session, CODEC, PARAMETERS } from '../../../../../support/phone/phone-video.mjs';

const START = [Buffer.from([0]), CODEC, session(576, 1280), PARAMETERS];
const until = async (/** @type {() => unknown} */ done) => { for (let left = 300; left && !done(); left--) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(done(), 'não aconteceu a tempo'); };

/** A phone whose server the test drives: each opening is one `served` entry. */
function phone(id, { answers = true, starts = true } = {}) {
  const served = [], frames = [], asked = [];
  let clock = 100000;
  const state = { answers, there: true };
  const deps = {
    tool: async () => 'adb', now: () => clock, server: async () => ({ file: '/app/servidor', version: '5.0.1' }),
    exec: async (_adb, args) => {
      const said = args.filter(item => item !== '-s' && item !== id).join(' '); asked.push(said);
      if (said === 'devices -l') return `List of devices attached\n${state.there ? `${id}\tdevice\n` : ''}`;
      if (said === 'shell wm size') return 'Physical size: 1080x2400';
      if (said.startsWith('forward tcp:0')) return '41000';
      if (said === 'shell true' && !state.answers) throw new Error('sem resposta');
      return '';
    },
    start: (_adb, args) => { const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), args, kill() { setImmediate(() => child.emit('exit')); } }); served.push({ child }); if (!starts) setImmediate(() => child.emit('exit')); return child; },
    connect: () => {
      const socket = Object.assign(new EventEmitter(), { destroyed: false, setNoDelay() {}, resume() {}, destroy() { if (!socket.destroyed) { socket.destroyed = true; setImmediate(() => socket.emit('close')); } } });
      const own = served.at(-1); own.socket = socket;
      setImmediate(() => socket.emit('data', Buffer.concat(START)));
      return socket;
    },
  };
  return { served, frames, asked, state, tick: ms => { clock += ms; }, now: () => clock, open: () => startScreenStream('android', id, frame => frames.push(frame), /** @type {any} */ (deps)),
    send: (at, key) => served.at(-1).socket.emit('data', picture(at, [1], key)), kinds: kind => frames.filter(frame => frame.kind === kind) };
}

test('a tela abre com o tamanho que o toque usa e acompanha o giro do celular', async () => {
  const one = phone('celular1'), stream = await one.open();
  await until(() => one.kinds('meta').length === 1);
  assert.deepEqual([one.frames[0].width, one.frames[0].height], [1080, 2400]);
  one.served[0].socket.emit('data', session(1280, 576));
  await until(() => one.kinds('meta').length === 2);
  assert.deepEqual([one.frames[1].width, one.frames[1].height], [2400, 1080]);
  stream.stop(); stream.stop();
});

test('conexão que cai no meio volta sozinha e a janela nunca ouve falar dela', async () => {
  const one = phone('celular2'), stream = await one.open();
  await until(() => one.kinds('meta').length === 1);
  for (let drops = 0; drops < 5; drops++) {
    one.send(1000, true); one.tick(5000);
    one.served.at(-1).socket.destroy();
    await until(() => one.kinds('meta').length === drops + 2);
  }
  assert.equal(one.kinds('end').length, 0);
  stream.stop();
});

test('imagem que ficou para trás recomeça mais leve em vez de mostrar o passado', async () => {
  const one = phone('celular3'), stream = await one.open();
  await until(() => one.kinds('meta').length === 1);
  const taken = one.now(); one.send(taken, true);
  for (let late = 0; late < 7; late++) { one.tick(500); one.send(taken + 10 + late, false); }
  await until(() => one.served.length === 2);
  const bits = served => Number(/video_bit_rate=(\d+)/.exec(served.child.args.join(' '))[1]);
  assert.ok(bits(one.served[1]) < bits(one.served[0]));
  stream.stop();
});

test('um pico de atraso curto não recomeça nada', async () => {
  const one = phone('celular4'), stream = await one.open();
  await until(() => one.kinds('meta').length === 1);
  const taken = one.now(); one.send(taken, true); one.tick(1000); one.send(taken + 10, false); one.send(one.now(), false); one.tick(2000); one.send(one.now(), false);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(one.served.length, 1);
  assert.equal(one.kinds('h264').length, 4);
  stream.stop();
});

test('servidor que nunca abre termina com a causa em vez de tentar para sempre', async () => {
  const one = phone('celular5', { starts: false }); await one.open();
  await until(() => one.kinds('end').length === 1);
  assert.equal(one.kinds('end')[0].reason, 'SCREEN_STREAM_FAILED');
  assert.equal(one.served.length, 3);
});

test('celular que ficou mudo é conferido, e a conexão morta é trocada por outra', async () => {
  const one = phone('celular6'), stream = await one.open();
  await until(() => one.kinds('meta').length === 1);
  one.send(one.now(), true); one.state.answers = false; one.tick(5000);
  for (let left = 500; left && one.served.length < 2; left--) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(one.asked.includes('reconnect'));
  assert.equal(one.served.length, 2);
  stream.stop();
});
