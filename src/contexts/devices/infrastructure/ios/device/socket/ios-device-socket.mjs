import net from 'node:net';
import tls from 'node:tls';
import { decodeXml, encodeXml } from '../../../../../../shared/text/plain/plist.mjs';
import { USBMUXD, LOCKDOWN_PORT, SERVICE } from './ios-device-socket.constants.mjs';

const htons = port => ((port & 255) << 8) | (port >> 8);

/** One message to usbmuxd: a plist after its own 16-byte header. @param {Record<string, unknown>} message */
export function muxPacket(message) {
  const body = Buffer.from(encodeXml({ ClientVersionString: 'mobile-runner', ProgName: 'mobile-runner', ...message }));
  const head = Buffer.alloc(16);
  head.writeUInt32LE(16 + body.length, 0); head.writeUInt32LE(1, 4); head.writeUInt32LE(8, 8); head.writeUInt32LE(1, 12);
  return Buffer.concat([head, body]);
}

/** One request to usbmuxd (plist over its own 16-byte header); resolves with the reply and the still-open socket. */
function muxRequest(socketPath, message, { keep = false } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let pending = Buffer.alloc(0);
    const onData = chunk => {
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 16 || pending.length < pending.readUInt32LE(0)) return;
      socket.off('data', onData);
      // Whatever followed the reply belongs to the next reader: hold it until that reader resumes the socket.
      socket.pause();
      const reply = decodeXml(pending.subarray(16, pending.readUInt32LE(0)).toString('utf8'));
      const rest = pending.subarray(pending.readUInt32LE(0));
      if (rest.length) socket.unshift(rest);
      if (!keep) socket.destroy();
      resolve({ reply, socket });
    };
    socket.on('data', onData);
    socket.once('error', reject);
    socket.once('connect', () => socket.write(muxPacket(message)));
  });
}

/** Lockdown and the inspector service speak a 4-byte big-endian length and an XML plist. */
function lockdownCall(socket, message) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(encodeXml(message)), head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    let pending = Buffer.alloc(0);
    const onData = chunk => {
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 4 || pending.length < 4 + pending.readUInt32BE(0)) return;
      socket.off('data', onData);
      socket.pause();
      const length = pending.readUInt32BE(0);
      if (pending.length > 4 + length) socket.unshift(pending.subarray(4 + length));
      resolve(decodeXml(pending.subarray(4, 4 + length).toString('utf8')));
    };
    socket.on('data', onData);
    socket.resume();
    socket.once('error', reject);
    socket.write(Buffer.concat([head, body]));
  });
}

/**
 * Opens a physical iPhone's Web Inspector service the way the Apple tools do: usbmuxd to reach the device, lockdown (with the
 * pairing record this Mac already has from trusting the device) to start `com.apple.webinspector`, then the service socket.
 * Needs the iPhone connected by cable, unlocked once and trusted. `tlsConnect` is injectable for tests.
 * @param {{ udid: string, socketPath?: string, tlsConnect?: (socket: import('node:net').Socket, pair: { cert: string, key: string }) => import('node:net').Socket }} options
 */
export async function openDeviceSocket({ udid, socketPath = USBMUXD, tlsConnect = (socket, { cert, key }) => tls.connect({ socket, cert, key, rejectUnauthorized: false }) }) {
  const { reply: devices } = await muxRequest(socketPath, { MessageType: 'ListDevices' });
  const device = (devices.DeviceList ?? []).find(item => item.Properties?.SerialNumber === udid || item.Properties?.UDID === udid);
  if (!device) throw new Error('DEVICE_NOT_CONNECTED');
  const { reply: paired } = await muxRequest(socketPath, { MessageType: 'ReadPairRecord', PairRecordID: udid });
  const pair = decodeXml(Buffer.from(paired.PairRecordData).toString('utf8'));
  const connect = async port => {
    const { reply, socket } = await muxRequest(socketPath, { MessageType: 'Connect', DeviceID: device.DeviceID, PortNumber: htons(port) }, { keep: true });
    if (reply.Number !== 0) { socket.destroy(); throw new Error('DEVICE_CONNECT_FAILED'); }
    return socket;
  };
  const credentials = { cert: Buffer.from(pair.HostCertificate).toString('utf8'), key: Buffer.from(pair.HostPrivateKey).toString('utf8') };
  let lockdown = await connect(LOCKDOWN_PORT);
  try {
    const session = await lockdownCall(lockdown, { Label: 'mobile-runner', Request: 'StartSession', HostID: pair.HostID, SystemBUID: pair.SystemBUID });
    if (!session.SessionID) throw new Error('DEVICE_NOT_TRUSTED');
    if (session.EnableSessionSSL) lockdown = tlsConnect(lockdown, credentials);
    const service = await lockdownCall(lockdown, { Label: 'mobile-runner', Request: 'StartService', Service: SERVICE });
    if (!service.Port) throw new Error('INSPECTOR_UNAVAILABLE');
    const socket = await connect(service.Port);
    return service.EnableServiceSSL ? tlsConnect(socket, credentials) : socket;
  } finally { lockdown.destroy(); }
}

/**
 * A plain TCP stream to a port of a physical iPhone over usbmuxd (like `iproxy`). Fails with `DEVICE_NOT_CONNECTED` or `DEVICE_CONNECT_FAILED`.
 * @param {{ udid: string, port: number, socketPath?: string }} options
 */
export async function openDevicePort({ udid, port, socketPath = USBMUXD }) {
  const { reply: devices } = await muxRequest(socketPath, { MessageType: 'ListDevices' });
  const device = (devices.DeviceList ?? []).find(item => item.Properties?.SerialNumber === udid || item.Properties?.UDID === udid);
  if (!device) throw new Error('DEVICE_NOT_CONNECTED');
  const { reply, socket } = await muxRequest(socketPath, { MessageType: 'Connect', DeviceID: device.DeviceID, PortNumber: htons(port) }, { keep: true });
  if (reply.Number !== 0) { socket.destroy(); throw new Error('DEVICE_CONNECT_FAILED'); }
  socket.resume();
  return socket;
}
