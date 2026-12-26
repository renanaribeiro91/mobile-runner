// @ts-check
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RunnerError } from '../../domain/errors/errors.mjs';
import { MAX_TREE_BYTES } from './engine-entry.constants.mjs';
import { safe } from './engine-copy.mjs';

const require = createRequire(import.meta.url);

export function archiveLocation(file) {
  const parts = path.resolve(file).split(path.sep);
  const index = parts.findIndex(part => part.endsWith('.asar'));
  if (index < 0) return null;
  const archive = parts.slice(0, index + 1).join(path.sep) || path.sep;
  const suffix = parts.slice(index + 1);
  safe(suffix.length > 0 && suffix.every(part => part && part !== '.' && part !== '..'), 'ENGINE_ENTRY_INVALID');
  return { archive, suffix: suffix.join(path.sep) };
}

export function filesystemForArchive() {
  if (!process.versions.electron) return null;
  try { return require('original-fs'); }
  catch { throw new RunnerError('ENGINE_ARCHIVE_UNAVAILABLE'); }
}

export async function physicalArchiveHash(archive, originalFs) {
  const info = await originalFs.promises.lstat(archive);
  safe(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= MAX_TREE_BYTES, 'ENGINE_ARCHIVE_INVALID');
  const digest = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = originalFs.createReadStream(archive);
    stream.on('data', chunk => digest.update(chunk));
    stream.once('error', reject); stream.once('end', resolve);
  });
  return digest.digest('hex');
}
