import test from 'node:test';
import assert from 'node:assert/strict';
import { createVideoPackets } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/video-packets.mjs';
import { picture, session, CODEC, PARAMETERS } from '../../../../../support/phone/phone-video.mjs';

function reader() {
  const sizes = [], pictures = [];
  return { sizes, pictures, read: createVideoPackets({ onSize: size => sizes.push(size), onPicture: item => pictures.push(item) }) };
}
const video = Buffer.concat([CODEC, session(576, 1280), PARAMETERS, picture(1000, [5, 5], true), ...Array.from({ length: 11 }, (_, i) => picture(1016 + i * 16, [i])), session(1280, 576), picture(1300, [9], true)]);

test('onze quadros que chegam juntos saem os onze, inteiros e na ordem', () => {
  const { read, sizes, pictures } = reader();
  read(video);
  assert.deepEqual(sizes, [{ width: 576, height: 1280 }, { width: 1280, height: 576 }]);
  assert.equal(pictures.length, 13);
  assert.deepEqual(pictures.map(item => item.key), [true, ...Array(11).fill(false), true]);
  assert.deepEqual(pictures.slice(1, 12).map(item => item.data[0]), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(pictures[1].at, 1016);
});

test('quadro cortado pelo Wi-Fi em qualquer ponto chega inteiro', () => {
  const whole = reader(); whole.read(video);
  for (const size of [1, 3, 7, 13]) {
    const { read, pictures } = reader();
    for (let at = 0; at < video.length; at += size) read(video.subarray(at, at + size));
    assert.deepEqual(pictures, whole.pictures);
  }
});

test('todo quadro completo leva os parâmetros do vídeo, para a tela começar por ele', () => {
  const { read, pictures } = reader();
  read(video);
  for (const item of pictures.filter(found => found.key)) assert.deepEqual([...item.data.subarray(0, 3)], [7, 7, 7]);
  assert.equal(pictures[1].data.buffer.byteLength, pictures[1].data.length, 'cada quadro viaja sozinho para a janela');
});

test('o que não é vídeo é recusado em vez de encher a memória', () => {
  const { read } = reader();
  const wrong = Buffer.alloc(12); wrong.writeUInt32BE(0x7fffffff, 8);
  assert.throws(() => read(Buffer.concat([CODEC, wrong])), /fora do formato/);
});
