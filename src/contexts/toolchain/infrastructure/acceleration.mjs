// @ts-check
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Whether the emulator can use hardware acceleration, by asking it: `emulator -accel-check` exits 0 when one works (KVM, WHPX, AEHD, HAXM, HVF) and
 * non-zero when none does, whatever the text it prints. 'UNKNOWN' when the emulator could not be run at all.
 * @param {{ emulator: string, env?: NodeJS.ProcessEnv, signal?: AbortSignal, exec?: (file: string, args: string[], options: object) => Promise<unknown> }} options
 * @returns {Promise<'READY' | 'MISSING' | 'UNKNOWN'>}
 */
export async function checkAcceleration({ emulator, env, signal, exec = run }) {
  try { await exec(emulator, ['-accel-check'], { timeout: 60000, signal, env, windowsHide: true }); return 'READY'; }
  catch (error) { return typeof (/** @type {any} */ (error)?.code) === 'number' ? 'MISSING' : 'UNKNOWN'; }
}
