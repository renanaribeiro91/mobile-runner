import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createJpegSplitter, startMjpegStream } from '../../../../../../src/contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';

const jpeg = fill => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), Buffer.from([0xff, 0x00, fill, fill]), Buffer.from([0xff, 0xd9])]);

test('quadros JPEG saem inteiros mesmo cortados em pedaços e com o cabeçalho multipart no meio', () => {
  const frames = [];
  const split = createJpegSplitter(frame => frames.push(frame));
  const body = Buffer.concat([Buffer.from('--BoundaryString\r\nContent-type: image/jpeg\r\n\r\n'), jpeg(1), Buffer.from('\r\n--BoundaryString\r\n\r\n'), jpeg(2)]);
  for (let i = 0; i < body.length; i += 5) split(body.subarray(i, i + 5));
  assert.deepEqual(frames, [jpeg(1), jpeg(2)]);
});

test('um fluxo grande sai inteiro e em tempo linear, com cortes em qualquer ponto, inclusive entre o FF e o D9', () => {
  const body = size => { const data = Buffer.alloc(size); for (let i = 0; i < size; i++) { const value = (i * 31 + 7) & 0xff; data[i] = value === 0xff ? 0xfe : value; } data[1000] = 0xff; data[1001] = 0x00; return data; };
  const frames = Array.from({ length: 300 }, (_, index) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), body(150000 + index), Buffer.from([0xff, 0xd9])]));
  const stream = Buffer.concat(frames.flatMap(frame => [Buffer.from('--BoundaryString\r\nContent-type: image/jpeg\r\n\r\n'), frame, Buffer.from('\r\n')]));
  const received = [];
  const split = createJpegSplitter(frame => received.push(frame));
  const started = process.hrtime.bigint();
  let at = 0, seed = 7;
  while (at < stream.length) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const size = 1 + (seed % 70000);
    split(stream.subarray(at, at + size)); at += size;
  }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  assert.equal(received.length, frames.length);
  assert.ok(received.every((frame, index) => frame.equals(frames[index])));
  assert.ok(elapsedMs < 2000, `${(stream.length / 1e6).toFixed(0)} MB em ${elapsedMs.toFixed(0)} ms`);
  const bytewise = [];
  const slow = createJpegSplitter(frame => bytewise.push(frame));
  for (const frame of frames.slice(0, 2)) for (let i = 0; i < frame.length; i += 1) slow(frame.subarray(i, i + 1));
  assert.equal(bytewise.length, 2);
  assert.ok(bytewise[1].equals(frames[1]));
});

test('lê o servidor do WebDriverAgent (HTTP/1.0 multipart): tamanho em pixels primeiro, depois os quadros, e fim quando o aparelho para', async t => {
  const server = net.createServer(socket => {
    socket.write('HTTP/1.0 200 OK\r\nConnection: close\r\nContent-Type: multipart/x-mixed-replace; boundary=--BoundaryString\r\n\r\n');
    socket.write(Buffer.concat([Buffer.from('--BoundaryString\r\n\r\n'), jpeg(7), Buffer.from('\r\n')]));
    socket.end();
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const events = [];
  const ended = new Promise(resolve => startMjpegStream({ url: `http://127.0.0.1:${server.address().port}`, size: { width: 1170, height: 2532 },
    emit: event => { events.push(event); if (event.kind === 'end') resolve(); } }));
  await ended;
  assert.deepEqual(events.map(event => event.kind), ['meta', 'image', 'end']);
  assert.deepEqual([events[0].width, events[0].height, events[0].interactive], [1170, 2532, true]);
  assert.deepEqual(events[1].data, jpeg(7));
});

test('imagem que para de chegar com a conexão aberta (o iPhone sumiu do Wi-Fi) termina em segundos, em vez de ficar congelada como ao vivo', async t => {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('error', () => {});
    socket.write('HTTP/1.0 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=--BoundaryString\r\n\r\n');
    socket.write(Buffer.concat([Buffer.from('--BoundaryString\r\n\r\n'), jpeg(7), Buffer.from('\r\n')]));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  const events = [];
  await new Promise(resolve => startMjpegStream({ url: `http://127.0.0.1:${server.address().port}`, size: { width: 1, height: 1 }, silentMs: 150,
    emit: event => { events.push(event); if (event.kind === 'end') resolve(); } }));
  assert.deepEqual(events.map(event => event.kind), ['meta', 'image', 'end']);
  assert.equal(events[2].reason, 'DEVICE_UNREACHABLE');
});

test('sem servidor, o fim diz que o controle do iPhone não respondeu; parar antes não avisa nada', async () => {
  const events = [];
  await new Promise(resolve => startMjpegStream({ url: 'http://127.0.0.1:1', size: { width: 1, height: 1 }, emit: event => { events.push(event); if (event.kind === 'end') resolve(); } }));
  assert.equal(events.at(-1).reason, 'WDA_UNAVAILABLE');
  const quiet = [];
  startMjpegStream({ url: 'http://127.0.0.1:1', size: { width: 1, height: 1 }, emit: event => quiet.push(event) }).stop();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(quiet.map(event => event.kind), ['meta']);
});

test('dados do cabeçalho que imitam o fim da imagem não a cortam, em qualquer divisão dos blocos', () => {
  const image = Buffer.from([0xff, 0xd8, 0xff, 0xea, 0, 8, 1, 0xff, 0xd9, 2, 3, 4, 0xff, 0xda, 0, 3, 1, 9, 9, 0xff, 0, 9, 0xff, 0xd9]);
  for (let size = 1; size <= image.length * 2; size++) {
    const seen = [], split = createJpegSplitter(frame => seen.push(frame.toString('hex')));
    const bytes = Buffer.concat([image, image]);
    for (let at = 0; at < bytes.length; at += size) split(bytes.subarray(at, at + size));
    assert.deepEqual(seen, [image.toString('hex'), image.toString('hex')]);
  }
});
