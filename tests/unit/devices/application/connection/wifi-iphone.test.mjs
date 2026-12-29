import assert from 'node:assert/strict';
import test from 'node:test';
import { showWifiIphone } from '../../../../../src/contexts/devices/application/connection/wifi-iphone.mjs';

function shown({ control = false } = {}) {
  const frames = [], spares = [];
  let viewer, left = false;
  const receiver = { name: 'Mobile Runner (mac)', watch: (name, given) => { viewer = given; return { stop() { left = true; } }; } };
  const reserve = emit => { const item = { emit, stopped: false, stop() { item.stopped = true; } }; spares.push(item); return item; };
  const stream = showWifiIphone({ name: 'iPhone', receiver, emit: frame => frames.push(frame), ...(control ? { reserve } : {}) });
  return { frames, spares, stream, viewer: () => viewer, left: () => left };
}

test('sem cabo, a tela espera com os passos; escolhido no iPhone, o vídeo entra, e a espera volta se ele sair', () => {
  const { frames, stream, viewer, left } = shown();
  assert.deepEqual(frames[0].guide.steps.slice(1), ['Toque em Espelhar Tela.', 'Escolha Mobile Runner (mac).']);
  viewer().onOpen(); viewer().onFrame({ kind: 'video' });
  assert.deepEqual(frames.slice(1), [{ kind: 'hint' }, { kind: 'video' }]);
  viewer().onEnd();
  assert.ok(frames.at(-1).guide);
  stream.stop();
  assert.equal(left(), true);
});

test('o controle já aberto numa sessão mostra a tela sem pedir nada, e dá lugar ao vídeo', () => {
  const { frames, spares, stream, viewer } = shown({ control: true });
  spares[0].emit({ kind: 'image' });
  viewer().onOpen();
  spares[0].emit({ kind: 'image' });
  assert.deepEqual(frames, [{ kind: 'image' }, { kind: 'hint' }]);
  assert.equal(spares[0].stopped, true);
  viewer().onEnd();
  spares[1].emit({ kind: 'end', reason: 'DEVICE_UNREACHABLE' });
  assert.equal(frames.at(-1).reason, 'DEVICE_UNREACHABLE');
  stream.stop();
  assert.equal(spares[1].stopped, true);
});
