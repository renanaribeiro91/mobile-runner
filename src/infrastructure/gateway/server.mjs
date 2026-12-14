import http from 'node:http';
import { pinRemote } from '../../domain/remote-contract.mjs';
import { requireCondition } from '../../domain/errors.mjs';

export function manifestResponse({ method, pathname, origin }, remote, allowedOrigins = []) {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
  if (origin && !allowedOrigins.includes(origin)) return { status: 403, headers, body: '{}' };
  if (origin) { headers['access-control-allow-origin'] = origin; headers.vary = 'Origin'; }
  if (method !== 'GET') return { status: 405, headers, body: '{}' };
  if (pathname !== '/session.json') return { status: 404, headers, body: '{}' };
  const pin = pinRemote(remote);
  return { status: 200, headers, body: JSON.stringify({ schemaVersion: 1, remote: { url: pin.url, version: pin.version, exposes: pin.exposes } }) };
}
export async function startGateway({ remote, allowedOrigins = [] }) {
  pinRemote(remote);
  requireCondition(allowedOrigins.every(origin => { try { const url = new URL(origin); return ['http:', 'https:'].includes(url.protocol) && url.origin === origin && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); } catch { return false; } }), 'GATEWAY_ORIGIN_INVALID');
  const server = http.createServer((request, response) => {
    const result = manifestResponse({ method: request.method, pathname: request.url, origin: request.headers.origin }, remote, allowedOrigins);
    response.writeHead(result.status, result.headers); response.end(result.body);
  });
  server.requestTimeout = 5000; server.headersTimeout = 5000; server.maxHeadersCount = 32;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, async stop() { server.closeAllConnections(); await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); } };
}
