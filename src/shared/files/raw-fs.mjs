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

const REMOVE_WAITS_MS = [100, 200, 400, 800, 1500];
/** What passes by itself while a folder is deleted: something writing in it, or, on Windows, a file held for a moment. Elsewhere a refusal is final. */
const passing = (/** @type {string} */ platform, /** @type {string} */ code) => code === 'ENOTEMPTY' || code === 'EBUSY' || (platform === 'win32' && HELD.has(code));

/** A recursive delete that tries again as a whole: the retries of `rm` multiply at each folder level, and one held file deep inside took over 20 s to be told. */
export function createRemoveTree({ remove = fs.rm, platform = process.platform, waits = REMOVE_WAITS_MS } = {}) {
  return async (/** @type {string} */ target, { force = true } = {}) => {
    for (const wait of waits) {
      try { return await remove(target, { recursive: true, force }); }
      catch (error) { if (!passing(platform, /** @type {any} */ (error).code)) throw error; }
      await delay(wait);
    }
    return remove(target, { recursive: true, force });
  };
}
export const removeTree = createRemoveTree();
