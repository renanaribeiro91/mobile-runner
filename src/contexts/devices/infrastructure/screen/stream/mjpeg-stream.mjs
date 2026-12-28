// @ts-check
import http from 'node:http';
import { FF, SOI_BYTE, EOI_BYTE, SOS_BYTE, SILENT_MS, MAX_FRAME_BYTES } from './mjpeg-stream.constants.mjs';

/** Whether these bytes stop in the middle of a header segment, whose data may hold any bytes: what looked like the end of the image is part of it (macOS writes such data in the pictures of its screens). @param {Buffer} image */
function insideHeader(image) {
  for (let at = 2; image[at] === FF && image[at + 1] !== SOS_BYTE && image[at + 1] !== EOI_BYTE;) {
    if (at + 4 > image.length) return true;
    at += 2 + image.readUInt16BE(at + 2);
    if (at >= image.length) return true;
  }
  return false;
}

/**
 * Splits a byte stream into whole JPEG images: past the header, FF D9 only ends the image (an FF in its data is followed by 00).
 * Every byte is looked at once: the slices of a frame wait in a list and are joined (the one copy) when its end arrives, however many chunks it came in.
 */
export function createJpegSplitter(/** @type {(jpeg: Buffer) => void} */ onFrame) {
  /** @type {Buffer[]} */
  let parts = [];
  let size = 0, inFrame = false, carried = false;
  return (/** @type {Buffer} */ chunk) => {
    // Where the part of this chunk that belongs to the frame in progress begins.
    let start = 0, cursor = 0, held = carried;
    carried = false;
    for (;;) {
      let marker;
      if (held) { held = false; marker = 0; }
      else {
        const found = chunk.indexOf(FF, cursor);
        if (found < 0) break;
        marker = found + 1;
      }
      if (marker >= chunk.length) { carried = true; break; }
      const byte = chunk[marker];
      if (inFrame && byte === EOI_BYTE) {
        const image = Buffer.concat([...parts, chunk.subarray(start, marker + 1)]);
        if (insideHeader(image)) { cursor = marker + 1; continue; }
        onFrame(image);
        parts = []; size = 0; inFrame = false; cursor = marker + 1;
      } else if (!inFrame && byte === SOI_BYTE) {
        inFrame = true;
        if (marker === 0) { parts = [Buffer.from([FF])]; size = 1; start = 0; } else { start = marker - 1; }
        cursor = marker + 1;
      } else cursor = marker;
    }
    if (inFrame) {
      parts.push(chunk.subarray(start)); size += chunk.length - start;
      if (size > MAX_FRAME_BYTES) { parts = []; size = 0; inFrame = false; }
    }
  };
}

/**
 * The live screen WebDriverAgent serves (multipart JPEG), as the same frames the window draws for Android: one `meta` with the size in
 * pixels the taps use, then `image` frames, and `end` when the phone stops answering or goes silent.
 * @param {{ url: string, size: { width: number, height: number }, emit: (frame: any) => void, get?: typeof http.get, silentMs?: number }} deps
 */
export function startMjpegStream({ url, size, emit, get = http.get, silentMs = SILENT_MS }) {
  let stopped = false;
  emit({ kind: 'meta', width: size.width, height: size.height, codec: 'jpeg', interactive: true });
  const split = createJpegSplitter(data => { if (!stopped) emit({ kind: 'image', data }); });
  const end = (/** @type {string} */ reason) => { if (!stopped) { stopped = true; emit({ kind: 'end', reason }); } };
  const request = get(url, response => {
    response.on('data', split);
    response.on('end', () => end('DEVICE_UNREACHABLE'));
    response.on('error', () => end('DEVICE_UNREACHABLE'));
  });
  request.on('error', () => end('WDA_UNAVAILABLE'));
  request.setTimeout(silentMs, () => { end('DEVICE_UNREACHABLE'); request.destroy(); });
  return { stop() { stopped = true; request.destroy(); } };
}
