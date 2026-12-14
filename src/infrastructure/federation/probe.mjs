// @ts-check
import { requireCondition, RunnerError } from '../../domain/errors.mjs';
import { pinRemote } from '../../domain/remote-contract.mjs';

// HTTP transport evidence is deliberately separate from browser execution evidence.
export async function probeTransport(remote, { fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  const pin = pinRemote(remote); let response;
  try { response = await fetchImpl(pin.url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) }); }
  catch (error) {
    const code = error.cause?.code ?? error.code;
    const classification = { ENOTFOUND: 'DNS_FAILURE', ECONNREFUSED: 'CONNECTION_REFUSED', CERT_HAS_EXPIRED: 'TLS_FAILURE', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'TLS_FAILURE' }[code];
    throw new RunnerError(classification ?? (['TimeoutError', 'AbortError'].includes(error.name) ? 'REMOTE_TIMEOUT' : 'REMOTE_ENTRY_UNAVAILABLE'));
  }
  const mime = response.headers.get('content-type')?.split(';')[0];
  try {
    requireCondition(response.status === 200, response.status >= 300 && response.status < 400 ? 'REMOTE_REDIRECT_REJECTED' : 'REMOTE_HTTP_FAILURE', { status: response.status });
    requireCondition(['text/javascript', 'application/javascript'].includes(mime), 'REMOTE_MIME_INVALID');
    return { transport: 'PASS', startup: 'NOT_RUN', exposes: 'NOT_RUN', readiness: 'NOT_READY' };
  } finally { await response.body?.cancel(); }
}
