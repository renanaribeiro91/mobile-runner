// @ts-check
import * as patched from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

// Inside Electron (window, core and MCP alike), fs opens `.asar` files as folders: an app bundle cannot be measured,
// copied or deleted with it (`rm` stops at app.asar with ENOTEMPTY). `original-fs` is the plain one.
/** @type {typeof patched} */
const fs = process.versions.electron ? createRequire(import.meta.url)('original-fs').promises : patched;
export const { copyFile, cp, lstat, mkdir, open, readdir, readFile, readlink, rm, stat, writeFile } = fs;

const HELD = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RENAME_WAITS_MS = [20, 40, 80, 160, 320, 500];

/** Windows holds files briefly (antivirus, indexer, another read, a process still closing): replacing one there tries again before it fails. Elsewhere it is the plain rename. */
export function createRename({ move = fs.rename, platform = process.platform, waits = RENAME_WAITS_MS } = {}) {
  if (platform !== 'win32') return move;
  return async (/** @type {string} */ from, /** @type {string} */ to) => {
    for (const wait of waits) {
      try { return await move(from, to); }
      catch (error) { if (!HELD.has(/** @type {any} */ (error).code)) throw error; }
      await delay(wait);
    }
    return move(from, to);
  };
}
export const rename = createRename();

/** The same hold, for a recursive delete. */
export const removeTree = (/** @type {string} */ target, { force = true } = {}) => fs.rm(target, { recursive: true, force, maxRetries: 5, retryDelay: 200 });
