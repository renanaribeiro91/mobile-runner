// @ts-check
import http from 'node:http';

const FF = 0xff, SOI_BYTE = 0xd8, EOI_BYTE = 0xd9;
/** The agent sends frames even of a still screen: this long without a byte, the phone is gone although the connection still looks open. */
const SILENT_MS = 8000;
const MAX_FRAME_BYTES = 32 * 1024 * 1024;

/**
 * Splits a byte stream into whole JPEG images: entropy data never holds FF D9 (an FF there is followed by 00), so each SOI…EOI is one frame.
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
        parts.push(chunk.subarray(start, marker + 1));
        onFrame(Buffer.concat(parts));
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
