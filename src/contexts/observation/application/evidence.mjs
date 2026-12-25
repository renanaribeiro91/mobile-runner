// @ts-check
import { constants } from 'node:fs';
import { chmod, copyFile, link, writeFile } from 'node:fs/promises';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { createEvidenceFolder } from './evidence-folder.mjs';
import { isPhysicalIos } from '../../devices/infrastructure/ios/device/devicectl.mjs';
import { privateDirectory } from '../../../shared/files/owned-paths.mjs';
import { isRunning } from '../../../shared/domain/sessions/session-states.mjs';
import { MIN_FREE_BYTES } from './evidence.constants.mjs';

const stampOf = (/** @type {Date} */ date) => date.toISOString().replace(/[:.]/g, '-');

/**
 * Screenshots, videos and the evidence folder of a session, all inside dataDir.
 * @param {{ dataDir: string, live: (id: string) => any, read: (id: string) => Promise<{ root: string, state: any }>, logs: (query: object) => Promise<any[]>,
 *   captureScreen: (platform: string, device: string) => Promise<Buffer>, controlScreen?: (sessionId: string, options?: { start?: boolean }) => Promise<string>, startRecording: (platform: string, device: string, file: string) => Promise<{ stop: () => Promise<string[]> }>,
 *   steps?: ReturnType<typeof import('./step-recorder.mjs').createStepRecorder>, windowRecord?: (sessionId: string, action: 'start' | 'stop', options?: { steps: boolean }) => Promise<any>, webRecord?: (sessionId: string, action: 'start' | 'stop', params?: { file: string }) => Promise<any>, projectName?: (id: string) => Promise<string>, freeBytes?: (directory: string) => Promise<number>, now?: () => Date }} deps
 */
export function createEvidence({ dataDir, live, read, logs, captureScreen, controlScreen, startRecording, windowRecord, webRecord, steps, projectName = async id => id,
  freeBytes = freeBytesOf, now = () => new Date() }) {
  const recordings = new Map();
  /** Recordings being opened: a second request in that moment never starts another. */
  const opening = new Map();

  const liveSession = (/** @type {string} */ sessionId) => {
    const session = live(sessionId);
    if (!isRunning(session)) throw new RunnerError('SESSION_NOT_LIVE');
    return session;
  };
  const nativeDevice = (/** @type {any} */ session) => {
    if (!session.device?.id || isPhysicalIos(session.device.id)) throw new RunnerError('CAPTURE_UNSUPPORTED');
    return session.device.id;
  };
  const store = async (/** @type {string} */ sessionId, /** @type {string} */ kind) => privateDirectory(dataDir, `artifacts/${sessionId}/${kind}`);

  /** The picture of the live screen as a PNG, without saving it or switching the device control on (`start` false). */
  async function screenOf(/** @type {string} */ sessionId, /** @type {boolean} */ start) {
    const session = liveSession(sessionId);
    // The browser and a physical iPhone have no capture command; their picture comes from the screen control (base64 PNG), the one device_observe shows.
    const fromControl = session.platform === 'web' || Boolean(session.device?.id && isPhysicalIos(session.device.id));
    if (fromControl && !controlScreen) throw new RunnerError('CAPTURE_UNSUPPORTED');
    return fromControl ? Buffer.from(await /** @type {NonNullable<typeof controlScreen>} */ (controlScreen)(sessionId, { start }), 'base64') : await captureScreen(session.platform, nativeDevice(session));
  }

  /** Looks at the screen now: nothing is saved and nothing is started. */
  async function view(/** @type {string} */ sessionId) {
    return { dataUrl: `data:image/png;base64,${(await screenOf(sessionId, false)).toString('base64')}` };
  }

  async function capture(/** @type {string} */ sessionId) {
    const png = await screenOf(sessionId, true);
    const file = path.join(await store(sessionId, 'captures'), `${stampOf(now())}.png`);
    await writeFile(file, png, { mode: 0o600, flag: 'wx' });
    return { file, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
  }

  /** `withSteps` also saves, beside the video, what the person did while it recorded. @param {string} sessionId @param {{ withSteps?: boolean }} [options] */
  async function recordStart(sessionId, options = {}) {
    // One the window already finished and saved gives way to the next.
    if (opening.has(sessionId) || (recordings.has(sessionId) && !recordings.get(sessionId).saved) || steps?.active(sessionId)) throw new RunnerError('RECORDING_ALREADY_RUNNING');
    const started = openRecording(sessionId, options);
    opening.set(sessionId, started);
    try { return await started; } finally { opening.delete(sessionId); }
  }

  /** @param {string} sessionId @param {{ withSteps?: boolean }} options */
  async function openRecording(sessionId, { withSteps = false }) {
    const session = liveSession(sessionId);
    const web = session.platform === 'web';
    if (web && !webRecord) throw new RunnerError('CAPTURE_UNSUPPORTED');
    // A real iPhone has no recording command: the window records the picture it shows, exactly as its Gravar button does.
    if (windowRecord && isPhysicalIos(session.device?.id)) {
      await windowRecord(sessionId, 'start', { steps: withSteps });
      recordings.set(sessionId, { window: true });
      return { recording: true };
    }
    const device = web ? '' : nativeDevice(session);
    const directory = await store(sessionId, 'videos');
    if (await freeBytes(directory) < MIN_FREE_BYTES) throw new RunnerError('DISK_SPACE_CRITICAL');
    if (web) {
      // The browser window lives in main, which records it; the extension follows the encoder there.
      const started = await /** @type {NonNullable<typeof webRecord>} */ (webRecord)(sessionId, 'start', { file: path.join(directory, stampOf(now())) });
      recordings.set(sessionId, { recorder: { stop: async () => (await /** @type {NonNullable<typeof webRecord>} */ (webRecord)(sessionId, 'stop')).files }, file: started.file });
      if (withSteps) await steps?.start(sessionId).catch(() => {});
      return { recording: true };
    }
    const file = path.join(directory, `${stampOf(now())}.mp4`);
    recordings.set(sessionId, { recorder: await startRecording(session.platform, device, file), file });
    if (withSteps) await steps?.start(sessionId).catch(() => {});
    return { recording: true };
  }

  async function recordStop(/** @type {string} */ sessionId) {
    const entry = recordings.get(sessionId);
    requireCondition(entry, 'RECORDING_NOT_RUNNING');
    recordings.delete(sessionId);
    if (entry.saved) return entry.saved;
    if (entry.window) { const { file, folder, steps: written } = await /** @type {NonNullable<typeof windowRecord>} */ (windowRecord)(sessionId, 'stop'); return { file, files: [file], ...(written ? { steps: path.join(folder, written) } : {}) }; }
    steps?.end(sessionId);
    let files;
    try { files = await entry.recorder.stop(); requireCondition(files.length > 0, 'RECORDING_FAILED'); }
    catch (error) { steps?.drop(sessionId); throw error; }
    await Promise.all(files.map(file => chmod(file, 0o600)));
    // The video is the proof: a step by step that could not be written never costs it.
    const written = await steps?.save(sessionId, files[0]).catch(() => undefined);
    return { file: files[0], files, ...(written ? { steps: written } : {}) };
  }

  /** Whether the Runner itself (not the window) is recording this session. @param {string} sessionId */
  const recordingNow = sessionId => { const entry = recordings.get(sessionId); return entry ? !entry.window : opening.has(sessionId) && !isPhysicalIos(live(sessionId)?.device?.id); };
  /** The window's recording ended with nothing to save. @param {string} sessionId */
  const windowEnded = sessionId => { if (recordings.get(sessionId)?.window) recordings.delete(sessionId); };

  /**
   * What the window saved for a session (its Capturar and Gravar buttons) joins the session's evidence too; where the disk can, it takes no extra space.
   * A video the agent asked for and the person ended is kept for the agent's own stop. @param {string} sessionId @param {string[]} files
   */
  async function keep(sessionId, files) {
    const asked = recordings.get(sessionId);
    if (asked?.window && !files[0].endsWith('.png')) asked.saved = { file: files[0], files: [files[0]], ...(files[1] ? { steps: files[1] } : {}) };
    const directory = await store(sessionId, files[0].endsWith('.png') ? 'captures' : 'videos');
    for (const file of files) {
      const target = path.join(directory, path.basename(file));
      await link(file, target).catch(() => copyFile(file, target, constants.COPYFILE_FICLONE));
      await chmod(target, 0o600);
    }
  }

  /** Called when the core stops a session or shuts down, so no recorder outlives its device. */
  async function stopAll(/** @type {string} [sessionId] */ sessionId = undefined) {
    for (const id of sessionId ? [sessionId] : new Set([...recordings.keys(), ...opening.keys()])) {
      const entry = recordings.get(id), pending = opening.get(id);
      if (!entry && !pending) continue;
      const inWindow = entry ? entry.window : isPhysicalIos(live(id)?.device?.id);
      // A recording still opening is stopped as soon as it has opened.
      const stopped = Promise.resolve(pending).then(() => recordStop(id)).catch(() => {});
      // The window finishes its own file; a window that is closing never holds the core.
      if (!inWindow) await stopped;
    }
  }

  return { capture, view, recordStart, recordStop, recordingNow, windowEnded, keep, stopAll, evidence: createEvidenceFolder({ dataDir, read, logs, projectName, now }) };
}
