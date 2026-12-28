// @ts-check
import { VERSION } from '../identity/airplay-identity.constants.mjs';
import { MAX_BODY, MAX_HEAD, REASONS } from './airplay-requests.constants.mjs';

/** @typedef {{ method: string, path: string, protocol: string, headers: Record<string, string>, body: Buffer }} Request */
/** @typedef {{ status?: number, headers?: Record<string, string>, body?: Buffer }} Answer */

/** Splits what a connection sends into whole requests, however the network cut them. @param {(request: Request) => void} onRequest */
export function createRequestReader(onRequest) {
  /** @type {Buffer} */
  let held = Buffer.alloc(0);
  return (/** @type {Buffer} */ chunk) => {
    held = held.length ? Buffer.concat([held, chunk]) : chunk;
    for (;;) {
      const end = held.indexOf('\r\n\r\n');
      if (end < 0) { if (held.length > MAX_HEAD) throw new Error('AIRPLAY_REQUEST_INVALID'); return; }
      const [first, ...lines] = held.toString('latin1', 0, end).split('\r\n');
      const [method, path = '', protocol = ''] = first.split(' ');
      /** @type {Record<string, string>} */
      const headers = {};
      for (const line of lines) { const at = line.indexOf(':'); if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim(); }
      const length = Number(headers['content-length'] ?? 0);
      if (!Number.isInteger(length) || length < 0 || length > MAX_BODY) throw new Error('AIRPLAY_REQUEST_INVALID');
      const next = end + 4 + length;
      if (held.length < next) return;
      const body = Buffer.from(held.subarray(end + 4, next));
      held = held.subarray(next);
      onRequest({ method, path, protocol, headers, body });
    }
  };
}

/** @param {Request} request @param {Answer} answer */
export function writeAnswer({ protocol, headers: asked }, { status = 200, headers = {}, body = Buffer.alloc(0) }) {
  const all = { ...(asked.cseq ? { CSeq: asked.cseq } : {}), Server: `AirTunes/${VERSION}`, ...headers, ...(body.length ? { 'Content-Length': String(body.length) } : { 'Content-Length': '0' }) };
  return Buffer.concat([Buffer.from(`${protocol} ${status} ${REASONS[status]}\r\n${Object.entries(all).map(([name, value]) => `${name}: ${value}\r\n`).join('')}\r\n`, 'latin1'), body]);
}
