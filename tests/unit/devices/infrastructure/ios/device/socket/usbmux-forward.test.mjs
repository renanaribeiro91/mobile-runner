import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { decodeXml, encodeXml } from '../../../../../../../src/shared/text/plain/plist.mjs';
import { openDevicePort } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/socket/ios-device-socket.mjs';
import { createPortForward } from '../../../../../../../src/contexts/devices/infrastructure/connection/command/port-forward.mjs';

const UDID = '00008101-001650DC0E00801E';
const ntohs = value => ((value & 255) << 8) | (value >> 8);
const muxReply = (socket, message) => { const body = Buffer.from(encodeXml(message)), head = Buffer.alloc(16); head.writeUInt32LE(16 + body.length, 0); head.writeUInt32LE(1, 4); head.writeUInt32LE(8, 8); socket.write(Buffer.concat([head, body])); };

/** A usbmuxd on a real unix socket: it lists one iPhone and, on Connect to `listening`, turns the connection into a pipe to the server standing in for the phone. */
async function fakeUsbmuxd(t, { listening, target }) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mux-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const seen = [];
  const server = net.createServer(socket => {
    let pending = Buffer.alloc(0), piped = false;
    socket.on('data', chunk => {
      if (piped) return;
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 16 || pending.length < pending.readUInt32LE(0)) return;
      const length = pending.readUInt32LE(0), message = decodeXml(pending.subarray(16, length).toString('utf8')), rest = pending.subarray(length);
      pending = Buffer.alloc(0);
      seen.push(message.MessageType === 'Connect' ? `Connect ${ntohs(message.PortNumber)}` : message.MessageType);
      if (message.MessageType === 'ListDevices') return muxReply(socket, { DeviceList: [{ DeviceID: 7, Properties: { SerialNumber: UDID } }] });
      if (ntohs(message.PortNumber) !== listening) return muxReply(socket, { MessageType: 'Result', Number: 3 });
      muxReply(socket, { MessageType: 'Result', Number: 0 });
      piped = true; socket.removeAllListeners('data');
      const phone = net.connect(target, '127.0.0.1');
      phone.on('error', () => socket.destroy()); socket.on('error', () => phone.destroy());
      if (rest.length) phone.write(rest);
      socket.pipe(phone); phone.pipe(socket);
    });
    socket.on('error', () => {});
  });
  const file = path.join(dir, 'usbmuxd');
  await new Promise(resolve => server.listen(file, resolve)); t.after(() => server.close());
  return { file, seen };
}

test('a porta do iPhone vira uma porta do loopback: o HTTP do agente passa pelo usbmuxd e volta, e fechar derruba as conexões', async t => {
  const phone = http.createServer((request, response) => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ value: { ready: true, path: request.url } })); });
  await new Promise(resolve => phone.listen(0, '127.0.0.1', resolve)); t.after(() => phone.closeAllConnections() || phone.close());
  const mux = await fakeUsbmuxd(t, { listening: 8100, target: phone.address().port });
  const forward = await createPortForward({ open: () => openDevicePort({ udid: UDID, port: 8100, socketPath: mux.file }) });
  const answer = await (await fetch(`http://127.0.0.1:${forward.port}/status`)).json();
  assert.deepEqual(answer, { value: { ready: true, path: '/status' } });
  const second = await (await fetch(`http://127.0.0.1:${forward.port}/wda/screen`)).json();
  assert.equal(second.value.path, '/wda/screen');
  assert.deepEqual(mux.seen.filter(item => item.startsWith('Connect')), ['Connect 8100', 'Connect 8100']);
  await forward.close();
  await assert.rejects(fetch(`http://127.0.0.1:${forward.port}/status`));
});

test('cabo fora é DEVICE_NOT_CONNECTED e porta sem ninguém ouvindo é DEVICE_CONNECT_FAILED; o encaminhamento só derruba a conexão do cliente', async t => {
  const mux = await fakeUsbmuxd(t, { listening: 8100, target: 1 });
  await assert.rejects(openDevicePort({ udid: 'outro', port: 8100, socketPath: mux.file }), { message: 'DEVICE_NOT_CONNECTED' });
  await assert.rejects(openDevicePort({ udid: UDID, port: 9999, socketPath: mux.file }), { message: 'DEVICE_CONNECT_FAILED' });
  const forward = await createPortForward({ open: () => openDevicePort({ udid: UDID, port: 9999, socketPath: mux.file }) });
  t.after(() => forward.close());
  await assert.rejects(fetch(`http://127.0.0.1:${forward.port}/status`));
  assert.equal(forward.failure().message, 'DEVICE_CONNECT_FAILED', 'quem espera sabe por que não alcançou o aparelho');
});
