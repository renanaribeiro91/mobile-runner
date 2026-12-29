// @ts-check
import { execFile, spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { createJpegSplitter } from '../../screen/stream/mjpeg-stream.mjs';
import { imageSize } from '../../screen/stream/still-screen.mjs';

/** @typedef {{ helper: () => Promise<string>, args: string[] | (() => Promise<string[]>), causeOf: (said: string) => string | Promise<string> }} HelperPicture */

/** JPEG images one after the other: the size is said when it is known and when it turns. @param {(frame: any) => void} emit */
function readImages(emit) {
  /** @type {{ width: number, height: number } | undefined} */
  let size;
  return createJpegSplitter(data => {
    const found = imageSize(data);
    if (found.width !== size?.width || found.height !== size?.height) { size = found; emit({ kind: 'meta', ...found, codec: 'jpeg', interactive: false }); }
    emit({ kind: 'image', data });
  });
}

/**
 * The live screen of an iPhone read by a small program of this Mac, as the same frames every other screen uses: `meta` when its size is known or turns, `image`, and `end` with the cause.
 * The program writes to stdout what `read` understands (JPEG images, unless told) and, when it cannot go on, why on stderr; an empty line there says a slow picture is still arriving. One that stays quiet (`firstMs`, then `silentMs`) is ended.
 * `write` sends the program a line and `onSaid` hears what it says meanwhile.
 * @param {HelperPicture & { emit: (frame: any) => void, silentMs: number, firstMs: number, onSaid?: (said: string) => void, read?: (emit: (frame: any) => void) => (data: Buffer) => void, start?: typeof spawn }} options
 */
export function startHelperScreen({ helper, args, causeOf, emit, silentMs, firstMs, onSaid, read = readImages, start = spawn }) {
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  let stopped = false, said = '';
  /** @type {NodeJS.Timeout | undefined} */
  let silence;
  const stop = () => { stopped = true; clearTimeout(silence); child?.kill(); };
  const end = (/** @type {string} */ reason, /** @type {string} */ detail = '') => { if (stopped) return; stop(); emit({ kind: 'end', reason, ...(detail ? { detail } : {}) }); };
  const listen = (/** @type {number} */ ms) => { clearTimeout(silence); silence = setTimeout(() => end('DEVICE_UNREACHABLE'), ms); };
  const split = read(frame => { if (stopped) return; listen(silentMs); emit(frame); });
  void helper().then(async binary => {
    const given = typeof args === 'function' ? await args() : args;
    if (stopped) return;
    listen(firstMs);
    child = start(binary, given, { shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin?.on('error', () => {});
    child.stdout?.on('data', split);
    child.stderr?.on('data', data => { said = `${said}${data}`.trimStart().slice(-2000); onSaid?.(said); if (!stopped) listen(silentMs); });
    child.once('error', () => end('MIRRORING_HELPER_FAILED'));
    child.once('close', async () => end(await causeOf(said)));
  }).catch(error => end(error?.code ?? 'MIRRORING_HELPER_FAILED', error?.details?.reason));
  return { stop, write: (/** @type {string} */ text) => { child?.stdin?.write(text); } };
}

/** One picture (PNG) from the same program. @param {HelperPicture & { firstMs: number, run?: typeof execFile }} options @returns {Promise<Buffer>} */
export async function captureHelper({ helper, args, causeOf, firstMs, run = execFile }) {
  const binary = await helper(), given = typeof args === 'function' ? await args() : args;
  return new Promise((resolve, reject) => run(binary, given, { timeout: firstMs, maxBuffer: 64 << 20, encoding: 'buffer' }, async (error, stdout, stderr) =>
    error ? reject(new RunnerError(await causeOf(String(stderr)))) : resolve(stdout)));
}
