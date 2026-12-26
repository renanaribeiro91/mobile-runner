import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../../../shared/files/locks/toolchain-locks.mjs';
import { extractArchive } from '../../../../../../shared/process/downloads/safe-extract.mjs';
import { EXTRACT_TIMEOUT_MS } from './install-archive.constants.mjs';
import { withDownload } from './download.mjs';

/** Downloads, verifies and safely extracts one archive, then hands the extracted top-level folder to `place`. */
export async function installArchive({ entry, lock, place, maxExtractedBytes, extractTimeoutMs = EXTRACT_TIMEOUT_MS, ...download }) {
  const { root, options } = download;
  await withDownload(download, async archive => {
    const extracted = await mkdtemp(path.join(root, 'extract-'));
    try {
      await extractArchive(archive, extracted, { allowedName: name => name === entry || name.startsWith(`${entry}/`), onProgress: options.onProgress, signal: options.signal, timeout: extractTimeoutMs, maxBytes: maxExtractedBytes });
      const lockFile = await ownedPath(root, `${lock}.lock`);
      const handle = await takeToolchainLock(lockFile);
      try { await place(path.join(extracted, entry)); } finally { await releaseToolchainLock(handle, lockFile); }
    } finally { await rm(extracted, { recursive: true, force: true }); }
  });
}

/** `waiting` means the work continues outside the Runner (Apple's installer): not installed yet. */
export const installStatus = result => result?.pending ? 'waiting' : 'installed';

export const done = options => { try { options.onProgress?.({ step: 'done' }); } catch {} };
