// @ts-check
import { execFile } from '../../../../src/shared/process/execution/child/child.mjs';

/** What a program printed, or `null` when it failed. */
export const run = (/** @type {string} */ file, /** @type {string[]} */ args, /** @type {number} */ timeout = 60_000) => new Promise(resolve => {
  execFile(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
});
