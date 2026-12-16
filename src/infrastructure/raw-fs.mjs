// @ts-check
import * as patched from 'node:fs/promises';
import { createRequire } from 'node:module';

// Inside Electron (window, core and MCP alike), fs opens `.asar` files as folders: an app bundle cannot be measured,
// copied or deleted with it (`rm` stops at app.asar with ENOTEMPTY). `original-fs` is the plain one.
/** @type {typeof patched} */
const fs = process.versions.electron ? createRequire(import.meta.url)('original-fs').promises : patched;
export const { copyFile, cp, lstat, mkdir, open, readdir, readFile, readlink, rename, rm, stat, writeFile } = fs;

/** Windows holds files briefly (antivirus, indexer, a process still closing): a recursive delete retries before it fails. */
export const removeTree = (/** @type {string} */ target, { force = true } = {}) => fs.rm(target, { recursive: true, force, maxRetries: 5, retryDelay: 200 });
