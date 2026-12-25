import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside, ownedPath } from '../../../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths.mjs';
import { rename } from '../../../../../shared/files/raw-fs.mjs';
import { releaseToolchainLock, takeToolchainLock } from '../../../../../shared/files/toolchain-locks.mjs';
import { downloadFailure, downloadVerified } from '../../../../../shared/process/downloads/download-verified.mjs';
import { openDownload, readText } from '../../../../../shared/process/downloads/http-download.mjs';
import { extractArchive } from '../../../../../shared/process/downloads/safe-extract.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { caFile } from '../../environment/corporate-ca.mjs';

const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const DOWNLOAD_FAILURES = { interrupted: 'TOOLCHAIN_DOWNLOAD_INTERRUPTED', blocked: 'TOOLCHAIN_DOWNLOAD_BLOCKED', checksum: 'TOOLCHAIN_CHECKSUM_MISMATCH' };
const EXTRACT_TIMEOUT_MS = 5 * 60 * 1000;
export const requestContext = async options => ({ env: options.env ?? process.env, corporateCaFile: options.corporateCaFile ?? await caFile() ?? undefined, signal: options.signal, allowLoopbackHttp: options.allowLoopbackHttp === true });

/** A folder the Runner may write: inside `within` (the data folder, or the SDK folder the person already uses and the Runner may change), never beyond it, links included. */
export async function ownedRoot(root, within = dataDir) {
  requireCondition(inside(path.resolve(within), path.resolve(root)), 'TOOLCHAIN_INSTALL_FAILED');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const real = await realpath(root);
  requireCondition(real === path.resolve(root) || (within !== dataDir && inside(await realpath(within), real)), 'TOOLCHAIN_INSTALL_FAILED');
}

export const cancelledOr = (error, signal) => signal?.aborted
  // Hitting the overall deadline means the network was too slow, not that the user cancelled.
  ? new RunnerError(signal.reason?.name === 'TimeoutError' ? 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED')
  : downloadFailure(error, DOWNLOAD_FAILURES);

export async function fetchText(url, requestOptions, limit = 8 * 1024 * 1024) {
  try { return await readText(await openDownload(url, requestOptions), limit); }
  catch (error) { throw cancelledOr(error, requestOptions.signal); }
}

/**
 * Puts `source` at `destination` without ever leaving it empty: the new folder is first made next to the destination (a copy when `source` is on another disk, which
 * `rename` cannot cross), the existing one is moved aside, the new one takes its place, and only then is the old one deleted; if the swap fails the old one comes back.
 */
export async function swapInFolder(source, destination, { move = rename, copy = cp } = {}) {
  const staged = `${destination}.new-${randomUUID()}`, aside = `${destination}.old-${randomUUID()}`;
  // A swap cut short (the Runner closed mid-install) leaves `.new-*`/`.old-*` beside the folder; installs are serialized by the lock, so they are stale.
  const prefix = `${path.basename(destination)}.`;
  for (const name of await readdir(path.dirname(destination)).catch(() => [])) {
    if (name.startsWith(prefix) && /\.(?:new|old)-[0-9a-f-]{36}$/.test(name)) await rm(path.join(path.dirname(destination), name), { recursive: true, force: true });
  }
  try {
    try { await move(source, staged); }
    catch (error) { if (error.code !== 'EXDEV') throw error; await copy(source, staged, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }); }
    const existed = await lstat(destination).then(() => true, () => false);
    if (existed) await move(destination, aside);
    try { await move(staged, destination); }
    catch (error) { if (existed) await move(aside, destination).catch(() => {}); throw error; }
    await rm(aside, { recursive: true, force: true });
  } finally { await rm(staged, { recursive: true, force: true }); }
}

/** Downloads and verifies one file, hands it to `use` and deletes it whatever happens. */
export async function withDownload({ url, expectedHex, algorithm = 'sha256', root, options, maxBytes = MAX_ARCHIVE_BYTES, attempts, suffix = '.part' }, use) {
  const requestOptions = await requestContext(options);
  await ownedRoot(root);
  const archive = await ownedPath(root, `download-${randomUUID()}${suffix}`);
  try {
    try {
      await downloadVerified(url, { destination: archive, expectedHex, algorithm, maxBytes, attempts, requestOptions, onProgress: options.onProgress, signal: options.signal, retryDelayMs: options.retryDelayMs ?? 500,
        failureCodes: DOWNLOAD_FAILURES });
    } catch (error) { throw cancelledOr(error, options.signal); }
    await use(archive);
  } catch (error) {
    throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar ferramenta');
  } finally {
    await unlink(archive).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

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
