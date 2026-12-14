// @ts-check
import http from 'node:http';

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/** Splits a byte stream into whole JPEG images: entropy data never holds FF D9 (an FF there is followed by 00), so each SOI…EOI is one frame. */
export function createJpegSplitter(/** @type {(jpeg: Buffer) => void} */ onFrame) {
  /** @type {Buffer} */
  let pending = Buffer.alloc(0);
  return (/** @type {Buffer} */ chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    for (;;) {
      const start = pending.indexOf(SOI);
      if (start < 0) { pending = Buffer.alloc(0); return; }
      const end = pending.indexOf(EOI, start + 2);
      if (end < 0) { pending = pending.subarray(start); return; }
      onFrame(Buffer.from(pending.subarray(start, end + 2)));
      pending = pending.subarray(end + 2);
    }
  };
}

/**
 * The live screen WebDriverAgent serves (multipart JPEG), as the same frames the window draws for Android: one `meta` with the size in
 * pixels the taps use, then `image` frames, and `end` when the phone stops answering.
 * @param {{ url: string, size: { width: number, height: number }, emit: (frame: any) => void, get?: typeof http.get }} deps
 */
export function startMjpegStream({ url, size, emit, get = http.get }) {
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
  return { stop() { stopped = true; request.destroy(); } };
}
