import { createGzip, gunzipSync, inflateSync, brotliDecompressSync, constants } from 'node:zlib';

/** Smaller than this, the header costs more than what is saved. */
const WORTH = 1024;
const TEXT = /^(?:text\/(?:css|javascript)|application\/(?:[\w.+-]*javascript|(?:[\w.-]+\+)?json|wasm)|image\/svg\+xml)/i;
const accepts = value => /(?:^|,)\s*gzip\s*(?:;\s*q=(?!0(?:\.0*)?\s*(?:,|$))[\d.]+\s*)?(?:,|$)/i.test(String(value ?? ''));

/**
 * The headers of the same answer in gzip, or null when it goes as it came: a client that does not ask for it, a stream, a part (206), an answer with no body, one already compressed
 * or marked `no-transform`, and what does not shrink. An unknown length is accepted only from files of the app: JSON with no length may be a stream.
 */
export function gzipHeaders(req, response) {
  const { headers, statusCode } = response, type = String(headers['content-type'] ?? ''), length = headers['content-length'];
  if (req.method === 'HEAD' || !accepts(req.headers['accept-encoding']) || statusCode < 200 || [204, 205, 206].includes(statusCode) || statusCode >= 300 && statusCode < 400) return null;
  if (headers['content-encoding'] || headers['content-range'] || /no-transform/i.test(String(headers['cache-control'] ?? '')) || !TEXT.test(type)) return null;
  if (length === undefined ? /json/i.test(type) : Number(length) < WORTH) return null;
  const { 'content-length': _length, 'transfer-encoding': _chunked, 'accept-ranges': _ranges, etag, vary, ...kept } = headers;
  return { ...kept, 'content-encoding': 'gzip', vary: [vary, 'accept-encoding'].filter(Boolean).join(', '), ...(etag ? { etag: String(etag).startsWith('W/') ? etag : `W/${etag}` } : {}) };
}

/** Level 1: on the way to a phone the time is the network's, never the compressor's. */
export const fastGzip = () => createGzip({ level: constants.Z_BEST_SPEED });

/** The readable text of a body the app's server already sent compressed; undefined when it cannot be read. */
export function plainBody(body, encoding) {
  const read = { '': value => value, identity: value => value, gzip: gunzipSync, 'x-gzip': gunzipSync, deflate: inflateSync, br: brotliDecompressSync }[String(encoding ?? '').trim().toLowerCase()];
  try { return read?.(body); } catch { return undefined; }
}
