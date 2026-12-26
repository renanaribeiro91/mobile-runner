// @ts-check
import { access, appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { SESSION_ID } from '../../../src/shared/domain/sessions/identity/session-id.constants.mjs';
import { FPS, DRAIN_MS, MAX_WIDTH } from './web-recorder.constants.mjs';

// Runs in a hidden window of our own: draws each frame on a canvas and records it with the browser's MediaRecorder, the same encoder the device screen uses.
const SETUP = `(() => {
  const canvas = document.createElement('canvas');
  document.body.style.margin = '0';
  document.body.append(canvas);
  const context = canvas.getContext('2d');
  const type = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(item => MediaRecorder.isTypeSupported(item)) ?? '';
  const chunks = [];
  let pending = Promise.resolve();
  let recorder = null;
  const encode = blob => new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] ?? ''); reader.readAsDataURL(blob); });
  window.__runnerRecorder = {
    type,
    async draw(url) {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!recorder) {
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        context.drawImage(image, 0, 0);
        recorder = new MediaRecorder(canvas.captureStream(${FPS}), { mimeType: type, videoBitsPerSecond: 4000000 });
        recorder.ondataavailable = event => { if (event.data.size) pending = pending.then(() => encode(event.data)).then(base64 => { if (base64) chunks.push(base64); }); };
        recorder.start(1000);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    },
    take: () => chunks.splice(0),
    stop: () => new Promise(resolve => {
      if (!recorder || recorder.state === 'inactive') { pending.then(() => resolve(chunks.splice(0))); return; }
      recorder.onstop = () => { setTimeout(() => pending.then(() => resolve(chunks.splice(0))), 0); };
      recorder.stop();
    }),
  };
  return type;
})()`;

/** The video extension the hidden window's encoder produces. @param {string} type */
export const extensionOf = type => type.startsWith('video/mp4') ? 'mp4' : 'webm';

/** A recording file the core may ask for: inside dataDir/artifacts/<session>/videos, with a video extension. @param {string} dataDir @param {string} sessionId @param {unknown} file */
export function allowedFile(dataDir, sessionId, file) {
  if (!SESSION_ID.test(sessionId) || typeof file !== 'string' || !path.isAbsolute(file)) return false;
  const folder = path.join(dataDir, 'artifacts', sessionId, 'videos');
  const relative = path.relative(folder, path.resolve(file));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) && !relative.includes(path.sep) && /\.(mp4|webm)$/.test(relative);
}

/**
 * Video of a Web session's own browser window: frames come from the window itself (no screen-recording permission), so it works with the window behind others.
 * @param {{ BrowserWindow: any, dataDir: string }} deps
 */
export function createWebRecorder({ BrowserWindow, dataDir }) {
  /** @type {Map<string, { stop: () => Promise<string> }>} */
  const active = new Map();
  /** Recordings that end by themselves (the session's window or the app closed), kept for the stop that will ask for them. @type {Map<string, Promise<string>>} */
  const finished = new Map();

  /** Ends a recording nobody asked to stop yet. @param {string} sessionId @param {() => Promise<string>} end */
  function leave(sessionId, end) {
    const ending = end();
    finished.set(sessionId, ending);
    return ending.catch(() => {});
  }

  /** @param {string} sessionId @param {any} target the session's browser window @param {string} wanted the file path without extension decided by the core; the extension follows the encoder */
  async function start(sessionId, target, wanted) {
    if (active.has(sessionId)) throw Object.assign(new Error(), { code: 'RECORDING_ALREADY_RUNNING' });
    finished.delete(sessionId);
    if (!allowedFile(dataDir, sessionId, `${wanted}.webm`)) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
    const contents = target?.webContents;
    if (!contents || contents.isDestroyed?.()) throw Object.assign(new Error(), { code: 'WEB_CONTROL_UNAVAILABLE' });
    const hidden = new BrowserWindow({ show: false, width: 320, height: 240, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    let file = '';
    try {
      await hidden.loadURL('about:blank');
      const type = await hidden.webContents.executeJavaScript(SETUP);
      if (!type) throw Object.assign(new Error(), { code: 'CAPTURE_UNSUPPORTED' });
      file = `${wanted}.${extensionOf(type)}`;
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    } catch (error) { hidden.destroy(); throw error; }

    /** @type {any} */
    let latest = await contents.capturePage().catch(() => null);
    // The session's window may have closed during the steps above: nothing is left to record.
    if (contents.isDestroyed?.()) { hidden.destroy(); throw Object.assign(new Error(), { code: 'WEB_CONTROL_UNAVAILABLE' }); }
    let drawn = null;
    let writing = Promise.resolve();
    let stopped = false;
    const draw = () => {
      if (stopped || !latest || latest === drawn || latest.isEmpty?.()) return;
      drawn = latest;
      // A Retina window is 2× wide: 1280 is enough for a readable video and keeps main's JPEG work small.
      const image = latest.getSize().width > MAX_WIDTH ? latest.resize({ width: MAX_WIDTH }) : latest;
      const url = `data:image/jpeg;base64,${image.toJPEG(80).toString('base64')}`;
      void hidden.webContents.executeJavaScript(`window.__runnerRecorder.draw(${JSON.stringify(url)})`).catch(() => {});
    };
    const write = (/** @type {string[]} */ chunks) => { writing = writing.then(() => chunks.reduce((done, chunk) => done.then(() => appendFile(file, Buffer.from(chunk, 'base64'), { mode: 0o600 })), Promise.resolve())); return writing; };
    const drain = () => hidden.webContents.executeJavaScript('window.__runnerRecorder.take()').then(write).catch(() => {});
    contents.beginFrameSubscription(false, (/** @type {any} */ image) => { latest = image; });
    draw();
    const frames = setInterval(draw, 1000 / FPS);
    // The page repaints only when it changes: the same frame is drawn again so the video keeps its length.
    const keep = setInterval(() => { drawn = null; draw(); }, 1000);
    const drains = setInterval(drain, DRAIN_MS);

    const closed = () => leave(sessionId, stop);
    const end = async () => {
      stopped = true;
      active.delete(sessionId);
      contents.removeListener?.('destroyed', closed);
      clearInterval(frames); clearInterval(keep); clearInterval(drains);
      try { if (!contents.isDestroyed?.()) contents.endFrameSubscription(); } catch { /* the window may be closing */ }
      try { await write(await hidden.webContents.executeJavaScript('window.__runnerRecorder.stop()')); }
      finally { hidden.destroy(); }
      await access(file).catch(() => { throw Object.assign(new Error(), { code: 'RECORDING_EMPTY' }); });
      return file;
    };
    /** @type {Promise<string> | undefined} */
    let ending;
    const stop = () => ending ??= end();
    active.set(sessionId, { stop });
    // Closing the session's window ends the recording with what was captured.
    contents.once?.('destroyed', closed);
    return { file };
  }

  /** @param {string} sessionId */
  async function stop(sessionId) {
    const entry = active.get(sessionId);
    const ended = finished.get(sessionId);
    finished.delete(sessionId);
    if (!entry && ended) return { files: [await ended] };
    if (!entry) throw Object.assign(new Error(), { code: 'RECORDING_NOT_RUNNING' });
    return { files: [await entry.stop()] };
  }

  /** Ends every recording, keeping what was captured (the app is quitting). */
  const stopAll = () => Promise.all([...active].map(([sessionId, entry]) => leave(sessionId, entry.stop)));

  return { start, stop, stopAll, has: (/** @type {string} */ sessionId) => active.has(sessionId) };
}
