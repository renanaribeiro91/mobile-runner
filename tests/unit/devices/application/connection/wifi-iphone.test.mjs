import assert from 'node:assert/strict';
import test from 'node:test';
import { showWifiIphone } from '../../../../../src/contexts/devices/application/connection/wifi-iphone.mjs';

function shown() {
  const frames = [], spares = [];
  let viewer, left = false;
  const receiver = { name: 'Mobile Runner (mac)', watch: (name, given) => { viewer = given; return { stop() { left = true; } }; } };
  const reserve = emit => { const item = { emit, stopped: false, stop() { item.stopped = true; } }; spares.push(item); return item; };
  const stream = showWifiIphone({ name: 'iPhone', receiver, reserve, emit: frame => frames.push(frame) });
  return { frames, spares, stream, viewer: () => viewer, left: () => left };
}

test('sem cabo, a reserva mostra a tela e diz como ver ao vivo; escolhido no iPhone, o vídeo toma o lugar, e a reserva volta se ele sair', () => {
  const { frames, spares, stream, viewer, left } = shown();
  assert.deepEqual(frames[0].guide.steps.slice(1), ['Toque em Espelhar Tela.', 'Escolha Mobile Runner (mac).']);
  spares[0].emit({ kind: 'image' });
  viewer().onOpen(); viewer().onFrame({ kind: 'h264' });
  spares[0].emit({ kind: 'image' });
  assert.deepEqual(frames.slice(1), [{ kind: 'image' }, { kind: 'hint' }, { kind: 'h264' }]);
  assert.equal(spares[0].stopped, true);
  viewer().onEnd();
  assert.equal(frames.at(-1).kind, 'hint');
  spares[1].emit({ kind: 'end', reason: 'DEVICE_UNREACHABLE' });
  assert.equal(frames.at(-1).reason, 'DEVICE_UNREACHABLE');
  stream.stop();
  assert.deepEqual([spares[1].stopped, left()], [true, true]);
});

test('um iPhone antigo demais para a reserva continua esperando o vídeo', () => {
  const { frames, spares } = shown();
  spares[0].emit({ kind: 'end', reason: 'IPHONE_WIFI_OLD_IOS' });
  assert.deepEqual(frames.map(frame => frame.kind), ['hint']);
});
