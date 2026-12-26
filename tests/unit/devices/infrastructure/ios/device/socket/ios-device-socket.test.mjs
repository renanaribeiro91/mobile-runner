import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { decodeXml, encodeXml } from '../../../../../../../src/shared/text/plain/plist.mjs';
import { openDeviceSocket } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/socket/ios-device-socket.mjs';

const UDID = '00008101-001650DC0E00801E';
const ntohs = value => ((value & 255) << 8) | (value >> 8);
const muxReply = (socket, message) => { const body = Buffer.from(encodeXml(message)), head = Buffer.alloc(16); head.writeUInt32LE(16 + body.length, 0); head.writeUInt32LE(1, 4); head.writeUInt32LE(8, 8); socket.write(Buffer.concat([head, body])); };
const lockReply = (socket, message) => { const body = Buffer.from(encodeXml(message)), head = Buffer.alloc(4); head.writeUInt32BE(body.length); socket.write(Buffer.concat([head, body])); };

test('usbmuxd, lockdown e o serviço do Web Inspector em sequência, com o registro de pareamento do Mac', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mux-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const seen = [];
  const pair = encodeXml({ HostID: 'HOST', SystemBUID: 'BUID', HostCertificate: Buffer.from('CERT'), HostPrivateKey: Buffer.from('KEY') });
  const server = net.createServer(socket => {
    let pending = Buffer.alloc(0), mode = 'mux';
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      for (;;) {
        if (mode === 'mux') {
          if (pending.length < 16 || pending.length < pending.readUInt32LE(0)) return;
          const length = pending.readUInt32LE(0), message = decodeXml(pending.subarray(16, length).toString('utf8')); pending = pending.subarray(length);
          seen.push(message.MessageType);
          if (message.MessageType === 'ListDevices') muxReply(socket, { DeviceList: [{ DeviceID: 7, Properties: { SerialNumber: UDID } }] });
          else if (message.MessageType === 'ReadPairRecord') muxReply(socket, { PairRecordData: Buffer.from(pair) });
          else if (message.MessageType === 'Connect') {
            seen.push(`porta ${ntohs(message.PortNumber)}`);
            muxReply(socket, { MessageType: 'Result', Number: 0 });
            mode = ntohs(message.PortNumber) === 62078 ? 'lockdown' : 'service';
            if (mode === 'service') socket.write('inspetor');
          }
        } else if (mode === 'lockdown') {
          if (pending.length < 4 || pending.length < 4 + pending.readUInt32BE(0)) return;
          const length = pending.readUInt32BE(0), message = decodeXml(pending.subarray(4, 4 + length).toString('utf8')); pending = pending.subarray(4 + length);
          seen.push(message.Request);
          if (message.Request === 'StartSession') { assert.equal(message.HostID, 'HOST'); lockReply(socket, { SessionID: 'S', EnableSessionSSL: true }); }
          else if (message.Request === 'StartService') { assert.equal(message.Service, 'com.apple.webinspector'); lockReply(socket, { Port: 5000, EnableServiceSSL: false }); }
        } else return;
      }
    });
  });
  const file = path.join(dir, 'usbmuxd');
  await new Promise(resolve => server.listen(file, resolve)); t.after(() => server.close());
  const upgraded = [];
  const socket = await openDeviceSocket({ udid: UDID, socketPath: file, tlsConnect: (raw, credentials) => { upgraded.push(credentials); return raw; } });
  const first = await new Promise(resolve => { socket.once('data', resolve); socket.resume(); });
  assert.equal(first.toString(), 'inspetor');
  assert.deepEqual(seen, ['ListDevices', 'ReadPairRecord', 'Connect', 'porta 62078', 'StartSession', 'StartService', 'Connect', 'porta 5000']);
  assert.deepEqual(upgraded, [{ cert: 'CERT', key: 'KEY' }]);
  socket.destroy();
  await assert.rejects(openDeviceSocket({ udid: 'outro', socketPath: file }), { message: 'DEVICE_NOT_CONNECTED' });
});
