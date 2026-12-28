// @ts-check
import { createDecipheriv, createHash } from 'node:crypto';
import { COMPLETE_PICTURE, HEADER, KIND, MAX_PICTURE, START_CODE } from './airplay-video.constants.mjs';

/** @param {string} label @param {number | bigint} id @param {Buffer} key */
const derived = (label, id, key) => createHash('sha512').update(`${label}${id}`).update(key).digest().subarray(0, 16);

/** The decoder's parameters as a decoder reads them, from the record the iPhone sends. @param {Buffer} record @returns {Buffer | undefined} */
export function parametersOf(record) {
  if (record.length < 11) return undefined;
  const first = record.readUInt16BE(6), at = 8 + first + 1;
  if (at + 2 > record.length) return undefined;
  const second = record.readUInt16BE(at);
  if (at + 2 + second > record.length) return undefined;
  return Buffer.concat([START_CODE, record.subarray(8, 8 + first), START_CODE, record.subarray(at + 2, at + 2 + second)]);
}

/** Puts a start code where each unit's length was. Whether the picture is a complete one; nothing when the bytes are not a picture. @param {Buffer} picture @returns {{ key: boolean } | undefined} */
export function markUnits(picture) {
  let key = false;
  for (let at = 0; at < picture.length;) {
    if (at + 5 > picture.length) return undefined;
    const length = picture.readUInt32BE(at);
    if (!length || length > picture.length - at - 4 || picture[at + 4] & 0x80) return undefined;
    key ||= (picture[at + 4] & 0x1f) === COMPLETE_PICTURE;
    START_CODE.copy(picture, at);
    at += 4 + length;
  }
  return { key };
}

/**
 * Reads the iPhone's video: every picture comes with its length and sealed, and the decoder's parameters go in front of each complete one, as in the Android's (video-packets.mjs).
 * @param {{ key: Buffer, id: number | bigint, onSize: (size: { width: number, height: number }) => void, onPicture: (picture: { key: boolean, data: Uint8Array }) => void }} deps
 */
export function createAirplayVideo({ key, id, onSize, onPicture }) {
  const opener = createDecipheriv('aes-128-ctr', derived('AirPlayStreamKey', id, key), derived('AirPlayStreamIV', id, key));
  /** @type {Buffer[]} */
  let chunks = [];
  let held = 0, need = HEADER;
  /** @type {Buffer | undefined} */
  let header;
  /** @type {Buffer} */
  let parameters = Buffer.alloc(0);
  let size = '';
  /** @param {Buffer} head @param {Buffer} body */
  const read = (head, body) => {
    if (head[4] === KIND.picture) {
      const picture = opener.update(body), found = markUnits(picture);
      if (!found) throw new Error('AIRPLAY_VIDEO_INVALID');
      onPicture({ key: found.key, data: new Uint8Array(found.key ? Buffer.concat([parameters, picture]) : picture) });
    } else if (head[4] === KIND.parameters) {
      const found = parametersOf(body);
      if (!found) return;
      parameters = found;
      const width = Math.round(head.readFloatLE(56)), height = Math.round(head.readFloatLE(60));
      if (width > 0 && height > 0 && size !== `${width}x${height}`) { size = `${width}x${height}`; onSize({ width, height }); }
    }
  };
  return (/** @type {Buffer} */ chunk) => {
    chunks.push(chunk); held += chunk.length;
    if (held < need) return;
    let all = chunks.length === 1 ? chunk : Buffer.concat(chunks);
    while (all.length >= need) {
      const part = all.subarray(0, need);
      all = all.subarray(need);
      if (header) { const head = header; header = undefined; need = HEADER; read(head, part); continue; }
      const length = part.readUInt32LE(0);
      if (length > MAX_PICTURE) throw new Error('AIRPLAY_VIDEO_INVALID');
      if (!length) read(part, Buffer.alloc(0)); else { header = part; need = length; }
    }
    chunks = all.length ? [all] : []; held = all.length;
  };
}
