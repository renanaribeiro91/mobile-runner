import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { downloadFailure, downloadVerified } from '../../../../../../shared/process/downloads/download-verified.mjs';
import { openDownload, readText } from '../../../../../../shared/process/downloads/http-download.mjs';
import { toolFailure } from '../../../../../../shared/process/failures/tool-failure.mjs';
import { caFile } from '../../../environment/certificates/corporate-ca.mjs';
import { MAX_ARCHIVE_BYTES, DOWNLOAD_FAILURES } from './install-archive.constants.mjs';
import { ownedRoot } from './owned-folder.mjs';

export const requestContext = async options => ({ env: options.env ?? process.env, corporateCaFile: options.corporateCaFile ?? await caFile() ?? undefined, signal: options.signal, allowLoopbackHttp: options.allowLoopbackHttp === true });

export const cancelledOr = (error, signal) => signal?.aborted
  // Hitting the overall deadline means the network was too slow, not that the user cancelled.
  ? new RunnerError(signal.reason?.name === 'TimeoutError' ? 'TOOLCHAIN_DOWNLOAD_INTERRUPTED' : 'TOOLCHAIN_INSTALL_FAILED')
  : downloadFailure(error, DOWNLOAD_FAILURES);

export async function fetchText(url, requestOptions, limit = 8 * 1024 * 1024) {
  try { return await readText(await openDownload(url, requestOptions), limit); }
  catch (error) { throw cancelledOr(error, requestOptions.signal); }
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
