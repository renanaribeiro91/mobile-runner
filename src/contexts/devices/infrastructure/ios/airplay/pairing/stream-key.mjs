// @ts-check
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ACCEPTED, KEY, MESSAGE, REPLY, SEALED } from './stream-key.constants.mjs';

const VENDOR = new URL('../../../../../../../vendor/airplay/', import.meta.url);

/** @typedef {{ memory: WebAssembly.Memory, _initialize: () => void, message: () => number, cipher: () => number, key: () => number, decrypt: () => void }} Piece */
/** @type {Promise<{ replies: Buffer, piece: Piece }> | undefined} */
let loading;
const load = () => loading ??= (async () => {
  const [replies, code] = await Promise.all([readFile(new URL('setup-replies.bin', VENDOR)), readFile(new URL('playfair.wasm', VENDOR))]);
  const piece = /** @type {any} */ ((await WebAssembly.instantiate(new Uint8Array(code), {})).instance.exports);
  piece._initialize();
  return { replies, piece };
})().catch(error => { loading = undefined; throw error; });

/** Opens the key the iPhone sends its video with. The piece that does it is vendor/airplay, under its own licence and with its source. */
export async function createStreamKey() {
  const { replies, piece } = await load();
  /** @type {Buffer | undefined} */
  let message;
  return {
    /** The two questions the iPhone asks before it sends the key. @param {Buffer} body @returns {Buffer | undefined} */
    setup(body) {
      if (body[4] !== 3) return undefined;
      if (body.length === 16 && body[14] < 4) return replies.subarray(body[14] * REPLY, (body[14] + 1) * REPLY);
      if (body.length !== MESSAGE || body[12] > 3) return undefined;
      message = Buffer.from(body);
      return Buffer.concat([ACCEPTED, body.subarray(144, 164)]);
    },
    /** @param {Buffer} sealed @param {Buffer | undefined} secret what the two sides agreed on @returns {Buffer | undefined} */
    open(sealed, secret) {
      if (!message || sealed.length !== SEALED) return undefined;
      const memory = new Uint8Array(piece.memory.buffer);
      memory.set(message, piece.message()); memory.set(sealed, piece.cipher());
      piece.decrypt();
      const key = Buffer.from(new Uint8Array(piece.memory.buffer, piece.key(), KEY));
      return secret ? createHash('sha512').update(key).update(secret).digest().subarray(0, KEY) : key;
    },
  };
}
