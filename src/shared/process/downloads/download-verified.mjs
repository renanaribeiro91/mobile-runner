import { open } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { RunnerError, requireCondition } from '../../domain/errors/errors.mjs';
import { isPage, openDownload } from './http-download.mjs';
import { networkFailureOf } from '../failures/network-failure.mjs';
import { DOWNLOAD_ATTEMPTS, LONGEST_DELAY_MS } from './download-verified.constants.mjs';

const untrusted = error => /^(?:CERT_|UNABLE_TO_|SELF_SIGNED|DEPTH_ZERO|ERR_TLS_CERT|HOSTNAME_MISMATCH)/.test(error?.code ?? '');

/** Catalog error for a failed download, only as far as what was seen proves it: access refused, a certificate not accepted, a connection that did not hold; anything else is a plain install failure. */
export function downloadFailure(error, failureCodes) {
  if (error instanceof RunnerError && error.code !== 'TOOLCHAIN_INSTALL_FAILED') return error;
  const status = error?.details?.status;
  if ([401, 403, 407].includes(status)) return new RunnerError(failureCodes.blocked, { status });
  if (untrusted(error)) return new RunnerError('TOOLCHAIN_DOWNLOAD_CERTIFICATE');
  return new RunnerError(error?.details?.timeout || networkFailureOf(error?.code ?? '') ? failureCodes.interrupted : 'TOOLCHAIN_INSTALL_FAILED');
}
// Network drops and 5xx are worth resuming; 4xx, size limits, a certificate not accepted and other RunnerErrors are final.
const retryable = error => error?.details?.timeout === true || !untrusted(error) && (error instanceof RunnerError ? error.details?.status >= 500 : true);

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
 * `attempts`: how many cuts in a row it bears; a long download asks for more than the usual, so a network that drops for a minute does not throw it away.
 * Callers delete `destination` on failure. `failureCodes` names the catalog codes for a link that keeps dropping, for a page or a refusal in place of the file and for a digest mismatch.
 */
export async function downloadVerified(url, { destination, expectedHex, algorithm = 'sha256', maxBytes, requestOptions, onProgress, signal, retryDelayMs = 500, attempts = DOWNLOAD_ATTEMPTS, failureCodes }) {
  const output = await open(destination, 'ax', 0o600);
  let hash = createHash(algorithm), size = 0, totalBytes;
  const progress = () => { try { onProgress?.({ step: 'download', receivedBytes: size, ...(totalBytes === undefined ? {} : { totalBytes }) }); } catch {} };
  let lastProgress = performance.now();
  try {
    // Give up after `attempts` cuts in a row with no progress; a throttled link that keeps advancing goes on (bounded).
    for (let attempt = 1, stalled = 0; ; attempt++) {
      const startSize = size;
      try {
        const response = await openDownload(url, { ...requestOptions, rangeStart: size });
        if (isPage(response)) { response.destroy(); throw new RunnerError(failureCodes.blocked); }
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
        if (error.details?.page && stalled >= DOWNLOAD_ATTEMPTS) throw new RunnerError(failureCodes.blocked, { status: error.details.status });
        if (stalled >= attempts || attempt >= attempts * 10) throw new RunnerError(failureCodes.interrupted, { attempts: attempt });
        await delay(Math.min(retryDelayMs * stalled, LONGEST_DELAY_MS), undefined, { signal });
      }
    }
    await output.sync();
  } finally { await output.close(); }
  try { onProgress?.({ step: 'verify' }); } catch {}
  requireCondition(hash.digest('hex') === expectedHex, failureCodes.checksum);

}
