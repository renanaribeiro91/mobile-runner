// @ts-check
import { lstat, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { RunnerError } from '../../domain/errors/errors.mjs';
import { dataDir } from '../../files/paths/paths.mjs';
import { safe, materialize } from './engine-copy.mjs';
import { archiveLocation, filesystemForArchive, physicalArchiveHash } from './engine-archive.mjs';

/** Resolve a forkable engine module, copying ASAR-backed code to immutable dataDir storage. */
export async function resolveEngineEntry(entryUrl, { root = dataDir } = {}) {
  let entry;
  try { entry = entryUrl instanceof URL ? fileURLToPath(entryUrl) : fileURLToPath(new URL(entryUrl)); }
  catch { throw new RunnerError('ENGINE_ENTRY_INVALID'); }
  const location = archiveLocation(entry);
  if (!location) {
    const resolved = await realpath(entry).catch(() => { throw new RunnerError('ENGINE_ENTRY_MISSING'); });
    const info = await lstat(resolved);
    safe(info.isFile() && !info.isSymbolicLink(), 'ENGINE_ENTRY_INVALID');
    return resolved;
  }

  const info = await lstat(location.archive).catch(() => { throw new RunnerError('ENGINE_ARCHIVE_UNAVAILABLE'); });
  let sourceRoot; let packageHash;
  if (info.isDirectory()) {
    // Directory-backed ASAR fixture; production Electron archives are physical files.
    sourceRoot = await realpath(location.archive);
  } else {
    const originalFs = filesystemForArchive();
    safe(originalFs && info.isFile() && !info.isSymbolicLink(), 'ENGINE_ARCHIVE_INVALID');
    packageHash = await physicalArchiveHash(location.archive, originalFs);
    sourceRoot = location.archive;
  }
  return materialize(sourceRoot, packageHash, location.suffix, root);
}
