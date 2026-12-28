// @ts-check
import { createSocket } from 'node:dgram';
import net from 'node:net';
import { decodeBinary, encodeBinary } from '../../../../../../shared/text/plain/plist.mjs';
import { said } from '../../../connection/network/mdns-packet.mjs';
import { receiverInfo, servicesOf } from '../identity/airplay-identity.mjs';
import { createPairing } from '../pairing/airplay-pairing.mjs';
import { createStreamKey } from '../pairing/stream-key.mjs';
import { createAirplayVideo } from '../video/airplay-video.mjs';
import { startClock } from './airplay-clock.mjs';
import { AUDIO, AUDIO_LATENCY, SCREEN } from './airplay-connection.constants.mjs';
import { createRequestReader, writeAnswer } from './airplay-requests.mjs';

/** @typedef {import('./airplay-requests.mjs').Request} Request */
/** @typedef {import('./airplay-requests.mjs').Answer} Answer */
/** @typedef {{ onSize: (size: { width: number, height: number }) => void, onPicture: (picture: { key: boolean, data: Uint8Array }) => void, onEnd: () => void }} Sink */

const PLIST = { 'Content-Type': 'application/x-apple-binary-plist' }, BYTES = { 'Content-Type': 'application/octet-stream' };
const plist = (/** @type {any} */ value) => ({ headers: PLIST, body: encodeBinary(value) });

/**
 * One iPhone that chose this receiver, from its first question until it leaves. `admit` says who gets its picture; an iPhone nobody asked for is turned away.
 * The sound is received and dropped: only the screen is shown.
 * @param {{ socket: import('node:net').Socket, identity: import('../identity/airplay-identity.mjs').Identity, admit: (phone: { name: string, model: string }) => Sink | undefined }} options
 */
export function serveAirplay({ socket, identity, admit }) {
  const from = /** @type {string} */ (socket.localAddress), host = /** @type {string} */ (socket.remoteAddress);
  const pairing = createPairing(identity.privateKey);
  const streamKey = createStreamKey();
  /** @type {Set<() => void>} */
  const closers = new Set();
  /** @type {Sink | undefined} */
  let sink;
  /** @type {Buffer | undefined} */
  let key;
  let over = false;
  const leave = () => {
    if (over) return;
    over = true;
    socket.destroy();
    for (const close of closers) close();
    sink?.onEnd();
  };

  /** @param {number | bigint} id @returns {Promise<number>} the port the video comes to */
  const openVideo = id => new Promise((resolve, reject) => {
    const video = net.createServer(stream => {
      video.close();
      stream.setNoDelay(true);
      const read = createAirplayVideo({ key: /** @type {Buffer} */ (key), id, ...(/** @type {Sink} */ (sink)) });
      stream.on('data', chunk => { if (over) return; try { read(chunk); } catch { leave(); } });
      stream.on('error', leave); stream.on('close', leave);
      closers.add(() => stream.destroy());
    });
    video.once('error', reject);
    video.listen(0, from, () => { closers.add(() => video.close()); resolve(/** @type {net.AddressInfo} */ (video.address()).port); });
  });
  /** @returns {Promise<number>} */
  const openSound = () => new Promise((resolve, reject) => {
    const sound = createSocket('udp4');
    sound.once('error', reject);
    sound.bind(0, from, () => { sound.on('error', () => {}); closers.add(() => sound.close()); resolve(sound.address().port); });
  });

  /** @param {Request} request @returns {Promise<Answer>} */
  async function setup({ body }) {
    const asked = decodeBinary(body);
    /** @type {Record<string, any>} */
    const answer = {};
    if (Buffer.isBuffer(asked.ekey)) {
      sink ??= admit({ name: String(asked.name ?? ''), model: String(asked.model ?? '') });
      if (!sink) return { status: 401 };
      key = (await streamKey).open(asked.ekey, pairing.secret);
      if (!key) return { status: 400 };
      const clock = await startClock({ host, port: Number(asked.timingPort), from });
      closers.add(clock.stop);
      Object.assign(answer, { timingPort: clock.port, eventPort: 0 });
    }
    if (Array.isArray(asked.streams)) {
      if (!sink || !key) return { status: 400 };
      answer.streams = [];
      for (const { type, streamConnectionID } of asked.streams) {
        if (type === SCREEN) answer.streams.push({ type, dataPort: await openVideo(streamConnectionID) });
        else if (type === AUDIO) { const port = await openSound(); answer.streams.push({ type, dataPort: port, controlPort: port }); }
      }
    }
    return plist(answer);
  }

  /** @param {Request} request @returns {Promise<Answer>} */
  async function answerTo(request) {
    const { method, path, headers, body } = request;
    if (method === 'GET' && path.startsWith('/info')) {
      if (!headers['content-type']) return plist(receiverInfo(identity));
      const services = servicesOf(identity), wanted = decodeBinary(body).qualifier?.[0];
      return plist(wanted === 'txtAirPlay' ? { txtAirPlay: said(services.airplay.text) } : wanted === 'txtRAOP' ? { txtRAOP: said(services.raop.text) } : {});
    }
    if (method === 'POST' && path === '/pair-setup') return body.length === 32 ? { headers: BYTES, body: identity.publicKey } : { status: 400 };
    if (method === 'POST' && path === '/pair-verify') { const proof = pairing.verify(body); return proof ? { headers: BYTES, body: proof } : { status: 401 }; }
    if (method === 'POST' && path === '/fp-setup') { const reply = (await streamKey).setup(body); return reply ? { headers: BYTES, body: reply } : { status: 501 }; }
    if (method === 'SETUP') return setup(request);
    if (method === 'RECORD') return { headers: { 'Audio-Latency': AUDIO_LATENCY, 'Audio-Jack-Status': 'connected; type=analog' } };
    if (method === 'OPTIONS') return { headers: { Public: 'SETUP, RECORD, FLUSH, TEARDOWN, OPTIONS, GET_PARAMETER, SET_PARAMETER' } };
    if (method === 'GET_PARAMETER' && body.toString('latin1').startsWith('volume')) return { headers: { 'Content-Type': 'text/parameters' }, body: Buffer.from('volume: 0.0\r\n') };
    // Only the sound leaving keeps the picture.
    if (method === 'TEARDOWN') { if (!body.length || decodeBinary(body).streams?.some((/** @type {any} */ stream) => stream.type === SCREEN) !== false) setImmediate(leave); return {}; }
    return ['SET_PARAMETER', 'GET_PARAMETER', 'FLUSH'].includes(method) || path === '/feedback' || path === '/audioMode' ? {} : { status: 404 };
  }

  /** One at a time: the iPhone's next question counts on the answer before. */
  let turn = Promise.resolve();
  const read = createRequestReader(request => {
    turn = turn.then(async () => {
      if (over) return;
      const answer = await answerTo(request);
      if (over) for (const close of closers) close(); else socket.write(writeAnswer(request, answer));
    }).catch(leave);
  });
  socket.setNoDelay(true);
  socket.on('data', chunk => { try { read(chunk); } catch { leave(); } });
  socket.on('error', leave);
  socket.on('close', leave);
  return { leave };
}
