import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createJpegSplitter, startMjpegStream } from '../../src/infrastructure/control/mjpeg-stream.mjs';

const jpeg = fill => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0x00, fill, fill]), Buffer.from([0xff, 0xd9])]);

test('quadros JPEG saem inteiros mesmo cortados em pedaços e com o cabeçalho multipart no meio', () => {
  const frames = [];
  const split = createJpegSplitter(frame => frames.push(frame));
  const body = Buffer.concat([Buffer.from('--BoundaryString\r\nContent-type: image/jpeg\r\n\r\n'), jpeg(1), Buffer.from('\r\n--BoundaryString\r\n\r\n'), jpeg(2)]);
  for (let i = 0; i < body.length; i += 5) split(body.subarray(i, i + 5));
  assert.deepEqual(frames, [jpeg(1), jpeg(2)]);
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

test('sem servidor, o fim diz que o controle do iPhone não respondeu; parar antes não avisa nada', async () => {
  const events = [];
  await new Promise(resolve => startMjpegStream({ url: 'http://127.0.0.1:1', size: { width: 1, height: 1 }, emit: event => { events.push(event); if (event.kind === 'end') resolve(); } }));
  assert.equal(events.at(-1).reason, 'WDA_UNAVAILABLE');
  const quiet = [];
  startMjpegStream({ url: 'http://127.0.0.1:1', size: { width: 1, height: 1 }, emit: event => quiet.push(event) }).stop();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(quiet.map(event => event.kind), ['meta']);
});
