/// <reference lib="webworker" />
import { createAnnexBParser } from './annexb';

/** What the window sends the worker that paints the device screen: the page's main thread only forwards bytes. */
export type MirrorIn = { type: 'canvas'; canvas: OffscreenCanvas } | { type: 'start' } | { type: 'stop' } | { type: 'h264' | 'image'; data: Uint8Array } | { type: 'png'; id: number };
/** What it answers: the first picture of a start and every change of its size (the phone turned), a browser that cannot decode H.264, a screenshot. */
export type MirrorOut = { type: 'frame'; width: number; height: number } | { type: 'unsupported' } | { type: 'png'; id: number; bytes: Uint8Array | null };

let target: OffscreenCanvas | null = null;
let context: OffscreenCanvasRenderingContext2D | null = null;
let decoder: VideoDecoder | null = null;
let configured = '';
let waitingKey = true;
let announced = false;
let idle: ReturnType<typeof setTimeout> | undefined;
let decoding = false;

const tell = (message: MirrorOut) => postMessage(message);

function draw(image: VideoFrame | ImageBitmap) {
  if (!target || !context) return;
  const width = 'displayWidth' in image ? image.displayWidth : image.width;
  const height = 'displayHeight' in image ? image.displayHeight : image.height;
  const turned = target.width !== width || target.height !== height;
  if (turned) { target.width = width; target.height = height; }
  context.drawImage(image, 0, 0);
  if (!announced || turned) { announced = true; tell({ type: 'frame', width, height }); }
}

const parser = createAnnexBParser(unit => {
  if (decoder?.state !== 'configured' || (waitingKey && !unit.key)) return;
  // A decoder that falls behind drops to the next key frame instead of queueing pictures nobody will see.
  if (!unit.key && decoder.decodeQueueSize > 3) { waitingKey = true; return; }
  waitingKey = false;
  decoder.decode(new EncodedVideoChunk({ type: unit.key ? 'key' : 'delta', timestamp: Math.round(performance.now() * 1000), data: unit.data }));
}, codec => {
  if (codec === configured) return;
  if (typeof VideoDecoder === 'undefined') { tell({ type: 'unsupported' }); return; }
  decoder?.close();
  decoder = new VideoDecoder({ output: frame => { draw(frame); frame.close(); }, error: () => { waitingKey = true; } });
  decoder.configure({ codec, optimizeForLatency: true });
  configured = codec; waitingKey = true;
});

function stop() {
  clearTimeout(idle);
  if (decoder && decoder.state !== 'closed') decoder.close();
  decoder = null; configured = ''; waitingKey = true;
}

self.onmessage = async ({ data: message }: MessageEvent<MirrorIn>) => {
  if (message.type === 'canvas') { target = message.canvas; context = target.getContext('2d'); }
  else if (message.type === 'start') { stop(); announced = false; }
  else if (message.type === 'stop') stop();
  else if (message.type === 'h264') {
    parser.push(message.data);
    clearTimeout(idle); idle = setTimeout(() => parser.flush(), 40);
  } else if (message.type === 'image') {
    // A frame that arrives while the previous one is still being decoded is dropped: the screen shows the newest picture.
    if (decoding) return;
    decoding = true;
    try { const bitmap = await createImageBitmap(new Blob([message.data as BlobPart])); draw(bitmap); bitmap.close(); } catch { /* a broken frame is skipped */ } finally { decoding = false; }
  } else if (message.type === 'png') {
    const blob = await target?.convertToBlob({ type: 'image/png' }).catch(() => null);
    tell({ type: 'png', id: message.id, bytes: blob ? new Uint8Array(await blob.arrayBuffer()) : null });
  }
};
