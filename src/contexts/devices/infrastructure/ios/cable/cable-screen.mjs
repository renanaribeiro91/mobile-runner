// @ts-check
import { execFile, spawn } from '../../../../../shared/process/execution/child.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { createJpegSplitter } from '../../screen/mjpeg-stream.mjs';
import { imageSize } from '../../screen/still-screen.mjs';
import { CABLE_SOURCE } from './cable-helper.mjs';
import { ensureHelper } from '../mirroring/mirroring-helper.mjs';

/** Enough for a smooth picture without spending on the frames a window would not draw. */
const FRAMES_PER_SECOND = 30;
/** The phone sends frames even of a still screen; the first one also waits for the person to answer the macOS permission. */
const SILENT_MS = 8000, FIRST_MS = 60000;
/** @type {Record<string, string>} */
const CAUSES = { permission: 'IPHONE_CABLE_PERMISSION', 'same-name': 'IPHONE_CABLE_SAME_NAME' };

const causeOf = (/** @type {string} */ said) => CAUSES[said.trim().split('\n').at(-1) ?? ''] ?? 'DEVICE_UNREACHABLE';
const cableHelper = () => ensureHelper({ source: CABLE_SOURCE });

/** @typedef {{ helper?: () => Promise<string>, start?: typeof spawn, silentMs?: number, firstMs?: number }} Deps */

/**
 * The live screen of an iPhone on the cable, as the same frames every other screen uses: `meta` when its size is known or turns, `image`, and `end` with the cause.
 * @param {{ name: string, emit: (frame: any) => void } & Deps} options
 */
export function startCableScreen({ name, emit, helper = cableHelper, start = spawn, silentMs = SILENT_MS, firstMs = FIRST_MS }) {
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  let stopped = false, said = '';
  /** @type {NodeJS.Timeout | undefined} */
  let silence;
  /** @type {{ width: number, height: number } | undefined} */
  let size;
  const stop = () => { stopped = true; clearTimeout(silence); child?.kill(); };
  const end = (/** @type {string} */ reason, /** @type {string} */ detail = '') => { if (stopped) return; stop(); emit({ kind: 'end', reason, ...(detail ? { detail } : {}) }); };
  const listen = (/** @type {number} */ ms) => { clearTimeout(silence); silence = setTimeout(() => end('DEVICE_UNREACHABLE'), ms); };
  const split = createJpegSplitter(data => {
    if (stopped) return;
    listen(silentMs);
    const found = imageSize(data);
    if (found.width !== size?.width || found.height !== size?.height) { size = found; emit({ kind: 'meta', ...found, codec: 'jpeg', interactive: false }); }
    emit({ kind: 'image', data });
  });
  void helper().then(binary => {
    if (stopped) return;
    listen(firstMs);
    child = start(binary, [name, String(FRAMES_PER_SECOND)], { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout?.on('data', split);
    child.stderr?.on('data', data => { said = `${said}${data}`.slice(-2000); });
    child.once('error', () => end('MIRRORING_HELPER_FAILED'));
    child.once('close', () => end(causeOf(said)));
  }).catch(error => end(error?.code ?? 'MIRRORING_HELPER_FAILED', error?.details?.reason));
  return { stop };
}

/** One picture (PNG) of an iPhone on the cable, with nothing opened on it. @param {string} name @param {{ helper?: () => Promise<string>, run?: typeof execFile }} [deps] @returns {Promise<Buffer>} */
export async function captureCable(name, { helper = cableHelper, run = execFile } = {}) {
  const binary = await helper();
  return new Promise((resolve, reject) => run(binary, [name, 'png'], { timeout: FIRST_MS, maxBuffer: 64 << 20, encoding: 'buffer' }, (error, stdout, stderr) =>
    error ? reject(new RunnerError(causeOf(String(stderr)))) : resolve(stdout)));
}
