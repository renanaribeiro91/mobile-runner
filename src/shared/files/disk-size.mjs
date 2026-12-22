// @ts-check
import { lstat, readdir } from './raw-fs.mjs';
import { execFile } from '../process/child.mjs';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveBinary } from '../process/resolve-binary.mjs';

/** Space a file or folder takes on disk, in bytes (0 when it does not exist). */
export async function sizeOf(/** @type {string} */ target) {
  const stat = await lstat(target).catch(() => null);
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.size;
  // `du` reads gigabytes of node_modules in seconds where walking them file by file takes most of a minute.
  if (process.platform !== 'win32') {
    try { return Number((await promisify(execFile)(await resolveBinary('du'), ['-sk', target], { shell: false, timeout: 120000 })).stdout.split(/\s/)[0]) * 1024; }
    catch { /* walked below */ }
  }
  let total = 0;
  for (const name of await readdir(target)) total += await sizeOf(path.join(target, name));
  return total;
}
