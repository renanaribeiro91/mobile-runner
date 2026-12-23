import { open } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { RunnerError, requireCondition } from '../domain/errors.mjs';
import { openDownload } from './http-download.mjs';

const DOWNLOAD_ATTEMPTS = 5;
const tlsFailure = /^(CERT_|UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO|ERR_TLS|ERR_SSL|HOSTNAME_MISMATCH)/;

/** Catalog error for a failed download: access or certificate problems are named `blockedCode`; anything else is a plain install failure. */
export function downloadFailure(error, blockedCode) {
  if (error instanceof RunnerError && error.code !== 'TOOLCHAIN_INSTALL_FAILED') return error;
  const status = error?.details?.status;
  return [401, 403, 407].includes(status) || tlsFailure.test(error?.code ?? '') ? new RunnerError(blockedCode, { status })
    : new RunnerError('TOOLCHAIN_INSTALL_FAILED');
}
// Network drops and 5xx are worth resuming; 4xx, size limits and other RunnerErrors are final.
const retryable = error => error?.details?.timeout === true || (error instanceof RunnerError ? error.details?.status >= 500 : true);

/** The full size the server announces, if it does; a resumed answer has to continue exactly at `size`. */
function totalOf(response, size) {
  if (response.statusCode === 206) {
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers['content-range'] ?? '');
    if (!range || Number(range[1]) !== size) { response.destroy(); throw new RunnerError('TOOLCHAIN_INSTALL_FAILED'); }
    return Number(range[3]);
  }
  const length = response.headers['content-length'];
  return typeof length === 'string' && /^\d+$/.test(length) && Number.isSafeInteger(Number(length)) ? Number(length) : undefined;
}

/**
 * Downloads `url` into `destination` (created exclusively), resuming cut connections, and checks the digest.
 * Callers delete `destination` on failure. `failureCodes` names the catalog codes for a link that keeps dropping and for a digest mismatch.
 */
export async function downloadVerified(url, { destination, expectedHex, algorithm = 'sha256', maxBytes, requestOptions, onProgress, signal, retryDelayMs = 500, failureCodes }) {
  const output = await open(destination, 'ax', 0o600);
  let hash = createHash(algorithm), size = 0, totalBytes;
  const progress = () => { try { onProgress?.({ step: 'download', receivedBytes: size, ...(totalBytes === undefined ? {} : { totalBytes }) }); } catch {} };
  let lastProgress = performance.now();
  try {
    // Give up after DOWNLOAD_ATTEMPTS cuts in a row with no progress; a throttled link that keeps advancing goes on (bounded).
    for (let attempt = 1, stalled = 0; ; attempt++) {
      const startSize = size;
      try {
        const response = await openDownload(url, { ...requestOptions, rangeStart: size });
        const total = totalOf(response, size);
        if (response.statusCode !== 206 && size) { // The server ignored Range and resent the whole file.
          await output.truncate(0); hash = createHash(algorithm); size = 0;
        }
        requireCondition(total === undefined || total <= maxBytes, 'TOOLCHAIN_INSTALL_FAILED');
        totalBytes = total; if (attempt === 1) progress();
        for await (const chunk of response) {
          size += chunk.length; requireCondition(size <= maxBytes, 'TOOLCHAIN_INSTALL_FAILED');
          hash.update(chunk); await output.writeFile(chunk);
          const now = performance.now();
          if (now - lastProgress >= 250) { lastProgress = now; progress(); }
        }
        // A server that closes early without error would otherwise pass as a complete file.
        if (totalBytes !== undefined && size < totalBytes) throw Object.assign(new Error('truncated'), { code: 'ECONNRESET' });
        break;
      } catch (error) {
        if (signal?.aborted || !retryable(error)) throw error;
        stalled = size > startSize ? 1 : stalled + 1;
        if (stalled >= DOWNLOAD_ATTEMPTS || attempt >= DOWNLOAD_ATTEMPTS * 10) throw new RunnerError(failureCodes.interrupted, { attempts: attempt });
        await delay(retryDelayMs * stalled, undefined, { signal });
      }
    }
    await output.sync();
  } finally { await output.close(); }
  try { onProgress?.({ step: 'verify' }); } catch {}
  requireCondition(hash.digest('hex') === expectedHex, failureCodes.checksum);

}
