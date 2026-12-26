import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { wirChannel } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector-socket.mjs';
import { encodeBinary } from '../../../../../../../src/shared/text/plain/plist.mjs';

const frame = (selector, argument) => { const body = encodeBinary({ __selector: selector, __argument: argument }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); };
const socketOf = () => Object.assign(new EventEmitter(), { resume() {}, write() {}, destroy() {} });

test('mensagens do Web Inspector chegam inteiras de qualquer jeito que o socket as parta, e juntas numa leitura só', () => {
  const socket = socketOf(), received = [];
  const channel = wirChannel(socket);
  channel.onMessage = (selector, argument) => received.push([selector, argument]);
  const stream = Buffer.concat([frame('_rpc_a', { n: 1 }), frame('_rpc_b', { n: 2 }), frame('_rpc_c', { text: 'x'.repeat(300) })]);
  for (let at = 0; at < stream.length; at += 3) socket.emit('data', stream.subarray(at, at + 3));
  assert.deepEqual(received.map(([selector]) => selector), ['_rpc_a', '_rpc_b', '_rpc_c']);
  socket.emit('data', stream);
  assert.equal(received.length, 6);
});

test('uma mensagem de 30 MB em pedaços de 64 KB é juntada uma vez só e a seguinte ainda chega', () => {
  const socket = socketOf(), received = [];
  const channel = wirChannel(socket);
  channel.onMessage = selector => received.push(selector);
  const head = Buffer.alloc(4); head.writeUInt32BE(30 * 1024 * 1024);
  const big = Buffer.concat([head, Buffer.alloc(30 * 1024 * 1024, 1), frame('_rpc_next', {})]);
  const started = performance.now();
  for (let at = 0; at < big.length; at += 65536) socket.emit('data', big.subarray(at, at + 65536));
  const elapsedMs = performance.now() - started;
  assert.deepEqual(received, ['_rpc_next']);
  assert.ok(elapsedMs < 300, `a leitura levou ${Math.round(elapsedMs)} ms`);
});
