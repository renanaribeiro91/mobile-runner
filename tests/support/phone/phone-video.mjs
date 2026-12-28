/** The video of an Android phone as its server writes it (scrcpy v5.0.1: Streamer.java). */
export const CODEC = Buffer.from('h264');
const packet = (flags, body) => { const head = Buffer.alloc(12); head.writeBigUInt64BE(flags, 0); head.writeUInt32BE(body.length, 8); return Buffer.concat([head, Buffer.from(body)]); };
export const PARAMETERS = packet(1n << 62n, [7, 7, 7]);
/** @param {number} at when it was taken, in ms @param {number[]} body @param {boolean} [key] */
export const picture = (at, body, key = false) => packet(BigInt(at) * 1000n | (key ? 1n << 61n : 0n), body);
export const session = (width, height) => { const head = Buffer.alloc(12); head.writeUInt32BE(0x80000000, 0); head.writeUInt32BE(width, 4); head.writeUInt32BE(height, 8); return head; };
