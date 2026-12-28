import { createCipheriv, createHash, createPublicKey, diffieHellman, generateKeyPairSync, sign } from 'node:crypto';
import { createSocket } from 'node:dgram';
import net from 'node:net';
import { createStreamKey } from '../../../../../../src/contexts/devices/infrastructure/ios/airplay/pairing/stream-key.mjs';
import { decodeBinary, encodeBinary } from '../../../../../../src/shared/text/plain/plist.mjs';

const raw = key => key.export({ format: 'der', type: 'spki' }).subarray(-32);
const X25519 = Buffer.from('302a300506032b656e032100', 'hex');
const half = (...parts) => { const hash = createHash('sha512'); for (const part of parts) hash.update(part); return hash.digest().subarray(0, 16); };

/** An iPhone as the receiver sees one: it pairs, agrees on the video's key and sends H.264, with the same bytes on the network. */
export async function airplayPhone({ port, name, model = 'iPhone13,2', host = '127.0.0.1' }) {
  const socket = net.connect(port, host), clock = createSocket('udp4');
  await Promise.all([new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); }), new Promise(resolve => clock.bind(0, host, resolve))]);
  let held = Buffer.alloc(0), answered, sequence = 0, closed = false;
  socket.on('error', () => {});
  socket.on('close', () => { closed = true; answered?.({ status: 0 }); });
  socket.on('data', chunk => {
    held = Buffer.concat([held, chunk]);
    const end = held.indexOf('\r\n\r\n'); if (end < 0) return;
    const head = held.toString('latin1', 0, end), length = Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0);
    if (held.length < end + 4 + length) return;
    const body = held.subarray(end + 4, end + 4 + length); held = held.subarray(end + 4 + length);
    answered({ status: Number(head.split(' ')[1]), head, body });
  });
  const ask = (method, path, body = Buffer.alloc(0), headers = '') => new Promise(resolve => {
    answered = resolve;
    socket.write(Buffer.concat([Buffer.from(`${method} ${path} RTSP/1.0\r\nCSeq: ${++sequence}\r\n${headers}Content-Length: ${body.length}\r\n\r\n`), body]));
  });
  const plist = 'Content-Type: application/x-apple-binary-plist\r\n';
  const signer = generateKeyPairSync('ed25519'), keys = generateKeyPairSync('x25519');
  const first = await ask('POST', '/pair-verify', Buffer.concat([Buffer.from([1, 0, 0, 0]), raw(keys.publicKey), raw(signer.publicKey)]));
  const theirs = first.body.subarray(0, 32);
  const secret = diffieHellman({ privateKey: keys.privateKey, publicKey: createPublicKey({ key: Buffer.concat([X25519, theirs]), format: 'der', type: 'spki' }) });
  const seal = createCipheriv('aes-128-ctr', half('Pair-Verify-AES-Key', secret), half('Pair-Verify-AES-IV', secret));
  seal.update(Buffer.alloc(64));
  const proved = await ask('POST', '/pair-verify', Buffer.concat([Buffer.alloc(4), seal.update(sign(null, Buffer.concat([raw(keys.publicKey), theirs]), signer.privateKey))]));
  const message = Buffer.alloc(164, 7); message[4] = 3; message[12] = 1;
  const question = Buffer.alloc(16); question[4] = 3; question[14] = 1;
  const setups = [await ask('POST', '/fp-setup', question), await ask('POST', '/fp-setup', message)];
  // The receiver's own way of opening the key says what this sealed one is worth.
  const sealed = Buffer.alloc(72, 9), opener = await createStreamKey(); opener.setup(message);
  const key = opener.open(sealed, secret);
  const entered = await ask('SETUP', '/screen', encodeBinary({ ekey: sealed, name, model, timingPort: clock.address().port }), plist);
  const id = 9_007_199_254_740;
  let video, cipher;
  return {
    proved: proved.status, setups: setups.map(({ status, body }) => [status, body.length]), entered: entered.status, ask, get closed() { return closed; },
    async open() {
      const { streams } = decodeBinary((await ask('SETUP', '/screen', encodeBinary({ streams: [{ type: 110, streamConnectionID: id }] }), plist)).body);
      cipher = createCipheriv('aes-128-ctr', half(`AirPlayStreamKey${id}`, key), half(`AirPlayStreamIV${id}`, key));
      video = net.connect(streams[0].dataPort, host); video.on('error', () => {});
      await new Promise(resolve => video.once('connect', resolve));
    },
    parameters(sps, pps, width, height) {
      const body = Buffer.concat([Buffer.from([1, 100, 0, 31, 255, 225, 0, sps.length]), sps, Buffer.from([1, 0, pps.length]), pps]), head = Buffer.alloc(128);
      head.writeUInt32LE(body.length, 0); head[4] = 1; head.writeFloatLE(width, 56); head.writeFloatLE(height, 60);
      video.write(Buffer.concat([head, body]));
    },
    picture(...units) {
      const body = Buffer.concat(units.flatMap(unit => { const size = Buffer.alloc(4); size.writeUInt32BE(unit.length); return [size, unit]; })), head = Buffer.alloc(128);
      head.writeUInt32LE(body.length, 0);
      video.write(Buffer.concat([head, cipher.update(body)]));
    },
    leave() { video?.destroy(); socket.destroy(); clock.close(); },
  };
}
