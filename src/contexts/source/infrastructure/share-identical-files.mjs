// @ts-check
import path from 'node:path';
import { promisify } from 'node:util';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from '../../../shared/files/raw-fs.mjs';
import { execFile } from '../../../shared/process/child.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';

const MARK = '.files-shared';
const MIN_BYTES = 16 * 1024;
const RECENT_MS = 10 * 60 * 1000;
const PIECE = 256 * 1024;
const NOT_SHAREABLE = new Set(['ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL', 'ENOSYS', 'EPERM']);

const CLONE_FLAGS = process.platform === 'darwin' ? ['-c'] : process.platform === 'linux' ? ['--reflink=always'] : null;
const BATCH = 200;

/** Copy-on-write copies of `sources` into `directory`: the copies share their blocks with the originals until one is written, so no write ever reaches the other. Node's own copy does not clone on macOS. */
async function cloneInto(/** @type {string[]} */ sources, /** @type {string} */ directory) {
  const copy = await resolveBinary('cp');
  for (let at = 0; at < sources.length; at += BATCH) await promisify(execFile)(copy, [.../** @type {string[]} */ (CLONE_FLAGS), ...sources.slice(at, at + BATCH), `${directory}${path.sep}`], { shell: false, timeout: 120000 });
}

/**
 * Whether this disk clones files. Node's own copy never clones on macOS (it copies the bytes), so the system's `cp`, which fails instead of copying, answers once for the folder and does the work. Windows has no such copy: nothing is shared there.
 * @param {string} directory
 */
export async function canClone(directory) {
  if (!CLONE_FLAGS) return false;
  const from = path.join(directory, `.mr-clone-probe-${process.pid}`), to = `${from}.copy`;
  try {
    await writeFile(from, 'probe', { mode: 0o600 });
    await promisify(execFile)(await resolveBinary('cp'), [...CLONE_FLAGS, from, to], { shell: false, timeout: 15000 });
    return true;
  } catch { return false; } finally { await Promise.all([rm(from, { force: true }), rm(to, { force: true })]).catch(() => {}); }
}

async function* regularFiles(/** @type {string} */ directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) if (entry.isFile()) yield path.join(directory, entry.name);
  for (const entry of entries) if (entry.isDirectory() && entry.name !== '.cache') yield* regularFiles(path.join(directory, entry.name));
}

async function sameBytes(/** @type {string} */ left, /** @type {string} */ right) {
  const [a, b] = await Promise.all([open(left, 'r'), open(right, 'r')]);
  try {
    const first = Buffer.allocUnsafe(PIECE), second = Buffer.allocUnsafe(PIECE);
    for (;;) {
      const [x, y] = await Promise.all([a.read(first, 0, PIECE, null), b.read(second, 0, PIECE, null)]);
      if (x.bytesRead !== y.bytesRead || !first.subarray(0, x.bytesRead).equals(second.subarray(0, y.bytesRead))) return false;
      if (!x.bytesRead) return true;
    }
  } finally { await Promise.all([a.close(), b.close()]); }
}

/**
 * Makes identical files across dependency caches share their disk blocks (copy-on-write clones, never links, so a program that writes into one cache cannot change another).
 * Only files with the same path, size and mode and the same bytes are shared, and only files nobody touched in the last minutes; a file is replaced atomically, so a
 * running session keeps reading what it had open. Caches already done carry a marker and only lend their files; the pass stops by itself when the disk cannot clone, or when `budgetMs` runs out.
 * @param {string[]} roots complete caches, oldest first
 * @param {{ clone?: (sources: string[], directory: string) => Promise<unknown>, cloning?: (directory: string) => Promise<boolean>, budgetMs?: number, now?: () => number }} [options]
 * @returns {Promise<{ files: number, bytes: number, supported: boolean, finished: boolean }>}
 */
export async function shareIdenticalFiles(roots, { clone = cloneInto, cloning = canClone, budgetMs = 10 * 60 * 1000, now = Date.now } = {}) {
  const result = { files: 0, bytes: 0, supported: true, finished: true };
  const pending = [];
  for (const root of roots) if (!await lstat(path.join(root, MARK)).then(() => true, () => false)) pending.push(root);
  if (!pending.length) return result;
  if (!await cloning(path.dirname(pending[0]))) return { ...result, supported: false, finished: false };
  const deadline = now() + budgetMs;
  /** @type {Map<string, string>} */
  const owners = new Map();
  /** The identical files of one folder, replaced together: one copy command for the folder, then one atomic rename per file. @type {{ owner: string, file: string, size: number }[]} */
  let batch = [];
  const flush = async () => {
    const taken = batch; batch = [];
    if (!taken.length) return true;
    const temporary = path.join(path.dirname(taken[0].file), `.mr-share-${process.pid}`);
    try {
      await mkdir(temporary, { mode: 0o700 });
      await clone(taken.map(item => item.owner), temporary);
      for (const { file, size } of taken) { await rename(path.join(temporary, path.basename(file)), file); result.files++; result.bytes += size; }
    } catch (error) {
      if (NOT_SHAREABLE.has(/** @type {NodeJS.ErrnoException} */ (error)?.code ?? '') || /clonefile failed|Operation not (permitted|supported)|cannot clone/i.test(String(/** @type {any} */ (error)?.stderr ?? ''))) { result.supported = false; return false; }
    } finally { await rm(temporary, { recursive: true, force: true }).catch(() => {}); }
    return true;
  };
  for (const root of roots) {
    const mine = pending.includes(root);
    let aborted = false;
    for await (const file of regularFiles(root)) {
      if (batch.length && path.dirname(batch[0].file) !== path.dirname(file) && !await flush()) { result.finished = false; return result; }
      const stats = await lstat(file).catch(() => null);
      if (!stats?.isFile() || stats.size < MIN_BYTES) continue;
      const key = `${path.relative(root, file)}\0${stats.size}\0${stats.mode}`, owner = owners.get(key);
      if (!owner) { owners.set(key, file); continue; }
      if (!mine) continue;
      if (now() > deadline) { aborted = true; result.finished = false; break; }
      if (now() - stats.mtimeMs < RECENT_MS) continue;
      if (await sameBytes(owner, file).catch(() => false)) batch.push({ owner, file, size: stats.size });
    }
    if (!await flush()) { result.finished = false; return result; }
    if (mine && !aborted) await writeFile(path.join(root, MARK), '', { mode: 0o600 }).catch(() => {});
    if (aborted) break;
  }
  return result;
}
