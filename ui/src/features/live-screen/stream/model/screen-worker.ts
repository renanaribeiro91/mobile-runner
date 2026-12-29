/// <reference lib="webworker" />
import { codecOf } from './annexb';
import type { Cut } from '../types/screen-worker.types';
import { inOrder } from './picture-order';
import type { MirrorIn, MirrorOut } from '../types/screen-worker.types';

let target: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
let decoder: VideoDecoder | null = null;
let configured = '';
let waitingKey = true;
let announced = false;
let decoding = false;
let next: Uint8Array | null = null;
/** The newest picture that came already replaced: the ones before it are decoded and not drawn, so a screen opened late does not play what it missed. */
let missed = -1;
let clock = 0;
let cut: Cut | null = null;

const tell = (message: MirrorOut) => postMessage(message);

function draw(image: VideoFrame | ImageBitmap) {
  if (!target || !context) return;
  const seen = cut ?? { width: 'displayWidth' in image ? image.displayWidth : image.width, height: 'displayHeight' in image ? image.displayHeight : image.height, turn: 0 };
  const lying = seen.turn % 180 !== 0;
  const width = lying ? seen.height : seen.width, height = lying ? seen.width : seen.height;
  const turned = target.width !== width || target.height !== height;
  if (turned) { target.width = width; target.height = height; }
  if (seen.turn) { context.save(); context.translate(width / 2, height / 2); context.rotate(seen.turn * Math.PI / 180); context.translate(-seen.width / 2, -seen.height / 2); }
  if (cut) context.drawImage(image, 0, 0, cut.width, cut.height, 0, 0, cut.width, cut.height); else context.drawImage(image, 0, 0);
  if (seen.turn) context.restore();
  if (!announced || turned) { announced = true; tell({ type: 'frame', width, height }); }
}

function configure(codec: string | null) {
  if (!codec || codec === configured) return;
  if (typeof VideoDecoder === 'undefined') { tell({ type: 'unsupported' }); return; }
  if (decoder && decoder.state !== 'closed') decoder.close();
  // A decoder that failed is closed for good: the next complete picture opens another.
  decoder = new VideoDecoder({ output: frame => { if (frame.timestamp > missed) draw(frame); frame.close(); }, error: () => { configured = ''; waitingKey = true; } });
  decoder.configure({ codec, optimizeForLatency: true });
  configured = codec; waitingKey = true;
}

/** Every picture is decoded, even when many arrive together: each one is drawn over the one before, and skipping one would break all that follow until the next complete picture. */
function decode(key: boolean, past: boolean, data: Uint8Array) {
  if (key) configure(codecOf(data));
  if (decoder?.state !== 'configured' || (waitingKey && !key)) return;
  waitingKey = false;
  const timestamp = clock = Math.max(clock + 1, Math.round(performance.now() * 1000));
  if (past) missed = timestamp;
  decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp, data: key ? inOrder(data) : data }));
}

function stop() {
  if (decoder && decoder.state !== 'closed') decoder.close();
  decoder = null; configured = ''; waitingKey = true; next = null;
}

self.onmessage = async ({ data: message }: MessageEvent<MirrorIn>) => {
  if (message.type === 'canvas') { target = message.canvas; context = target.getContext('2d'); }
  else if (message.type === 'start') { stop(); announced = false; cut = null; }
  else if (message.type === 'cut') cut = message.cut;
  else if (message.type === 'stop') stop();
  else if (message.type === 'video') decode(message.key, message.past, message.data);
  else if (message.type === 'image') {
    // One picture is decoded at a time and only the newest waits: the last one is always drawn, for a source that sends nothing more while the screen stands still.
    next = message.data;
    if (decoding) return;
    decoding = true;
    while (next) {
      const data: Uint8Array = next; next = null;
      try { const bitmap = await createImageBitmap(new Blob([data as BlobPart])); draw(bitmap); bitmap.close(); } catch { /* a broken frame is skipped */ }
    }
    decoding = false;
  } else if (message.type === 'png') {
    const blob = await target?.convertToBlob({ type: 'image/png' }).catch(() => null);
    tell({ type: 'png', id: message.id, bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null });
  }
};
