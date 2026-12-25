import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { rename } from '../../../../shared/files/raw-fs.mjs';
import { openDownload, readText } from '../../../../shared/process/downloads/http-download.mjs';

const INDEX_URL = 'https://nodejs.org/dist/index.json';
const FRESH_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10000;
const MAX_BYTES = 8 * 1024 * 1024;

async function savedIndex(filename) {
  try {
    const info = await lstat(filename);
    requireCondition(info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'NODE_VERSION_UNRESOLVED');
    return Date.now() - info.mtimeMs < FRESH_MS ? JSON.parse(await readFile(filename, 'utf8')) : null;
  } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
}

async function saveIndex(runtimeDir, filename, index) {
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  requireCondition(await realpath(runtimeDir) === path.resolve(runtimeDir), 'NODE_VERSION_UNRESOLVED');
  const temporary = path.join(runtimeDir, `index-${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(index)); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, filename);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

/** The versions Node has published, asked once a day. */
export async function cachedIndex(runtimeDir, env, corporateCaFile) {
  const filename = path.join(runtimeDir, 'index.json');
  const saved = await savedIndex(filename);
  if (saved) return saved;
  let index;
  try { index = JSON.parse(await readText(await openDownload(INDEX_URL, { env, corporateCaFile, signal: AbortSignal.timeout(TIMEOUT_MS) }), MAX_BYTES)); }
  catch { throw new RunnerError('NODE_VERSION_UNRESOLVED'); }
  requireCondition(Array.isArray(index), 'NODE_VERSION_UNRESOLVED');
  await saveIndex(runtimeDir, filename, index);
  return index;
}
