// @ts-check
import { createSocket } from 'node:dgram';
import { ASK_MS, FROM_1900 } from './airplay-clock.constants.mjs';

/** @param {Buffer} packet @param {number} at @param {number} ms */
function writeTime(packet, at, ms) {
  packet.writeUInt32BE(Math.floor(ms / 1000) + FROM_1900, at);
  packet.writeUInt32BE(Math.floor((ms % 1000) / 1000 * 2 ** 32), at + 4);
}

/** Keeps the iPhone's clock and this computer's in step, without which the iPhone gives the connection up. @param {{ host: string, port: number, from: string }} phone @returns {Promise<{ port: number, stop: () => void }>} */
export function startClock({ host, port, from }) {
  const socket = createSocket('udp4');
  const request = Buffer.alloc(32);
  request.set([0x80, 0xd2, 0, 7]);
  const ask = () => { writeTime(request, 24, Date.now()); socket.send(request, port, host, () => {}); };
  socket.on('message', answer => { if (answer.length < 32) return; answer.copy(request, 8, 24, 32); writeTime(request, 16, Date.now()); });
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, from, () => {
      socket.on('error', () => {});
      ask();
      const timer = setInterval(ask, ASK_MS);
      resolve({ port: socket.address().port, stop() { clearInterval(timer); socket.close(); } });
    });
  });
}
