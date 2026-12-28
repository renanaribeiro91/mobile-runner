// @ts-check
import { HEADER_BYTES, FIRST_BYTES, SESSION, CONFIG, KEY, TIME, MAX_PACKET } from './video-packets.constants.mjs';

/** @typedef {{ key: boolean, at: number, data: Uint8Array }} Picture one whole picture, and when the phone took it (ms, the phone's clock) */

/**
 * Reads the video the phone's server sends (scrcpy v5.0.1: Streamer.java): every picture comes with its length, so one that arrives in pieces, or together with others, is never cut or lost.
 * The decoder's parameters come once; they go in front of each complete picture, so the video can be picked up from any of them.
 * @param {{ onSize: (size: { width: number, height: number }) => void, onPicture: (picture: Picture) => void }} deps
 */
export function createVideoPackets({ onSize, onPicture }) {
  /** @type {Buffer[]} */
  let chunks = [];
  let held = 0, need = FIRST_BYTES, started = false;
  let parameters = Buffer.alloc(0);
  /** @type {bigint | undefined} */
  let flags;
  return (/** @type {Buffer} */ chunk) => {
    chunks.push(chunk); held += chunk.length;
    if (held < need) return;
    let all = chunks.length === 1 ? chunk : Buffer.concat(chunks);
    while (all.length >= need) {
      const part = all.subarray(0, need);
      all = all.subarray(need);
      if (!started) { started = true; need = HEADER_BYTES; continue; }
      if (flags === undefined) {
        const head = part.readBigUInt64BE(0);
        if (head & SESSION) { onSize({ width: part.readUInt32BE(4), height: part.readUInt32BE(8) }); continue; }
        flags = head; need = part.readUInt32BE(8);
        if (need > MAX_PACKET) throw new Error('o vídeo do aparelho chegou fora do formato');
        continue;
      }
      if (flags & CONFIG) parameters = Buffer.from(part);
      // The bytes travel to the window on their own: a view would carry the whole chunk with it.
      else onPicture({ key: Boolean(flags & KEY), at: Number(flags & TIME) / 1000, data: new Uint8Array(flags & KEY ? Buffer.concat([parameters, part]) : part) });
      flags = undefined; need = HEADER_BYTES;
    }
    chunks = all.length ? [all] : []; held = all.length;
  };
}
