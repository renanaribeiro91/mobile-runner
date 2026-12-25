// @ts-check
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { resolveHost } from '../dns/resolving-proxy.mjs';

const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'host']);
let roots;
// Corporate TLS inspection roots live in the OS store, not in Node's bundle.
const trustedRoots = () => roots ??= [...tls.rootCertificates, ...(typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : [])];
const pass = (/** @type {Record<string, any>} */ headers) => Object.fromEntries(Object.entries(headers).filter(([name]) => !HOP.has(name)));

/**
 * Loopback route through which a page reaches a name the DNS of this Mac does not know: `/<scheme>/<host>/<path>` is fetched from `<scheme>://<host>/<path>` unchanged
 * (method, headers, body, status, response headers and bytes), the name resolved by the system first and by the public internet only when the system says it does not exist.
 * Only the hosts added are served, so the route is never an open proxy.
 * @param {{ resolve?: (host: string) => Promise<string>, timeoutMs?: number }} [options]
 */
export async function startHostRoute({ resolve = resolveHost, timeoutMs = 30000 } = {}) {
  const hosts = new Set();
  const server = http.createServer(async (req, res) => {
    const match = /^\/(https?)\/([^/?#]+)(.*)$/.exec(req.url ?? '');
    const [, scheme, authority, rest] = match ?? [];
    const host = authority?.split(':')[0].toLowerCase();
    if (!host || !hosts.has(host)) { res.writeHead(404); res.end(); return; }
    try {
      const address = await resolve(host);
      const port = Number(authority.split(':')[1] ?? (scheme === 'https' ? 443 : 80));
      const options = { host: address, port, method: req.method, path: rest || '/', headers: { ...pass(req.headers), host: authority }, timeout: timeoutMs };
      const upstream = scheme === 'https' ? https.request({ ...options, servername: host, ca: trustedRoots() }) : http.request(options);
      upstream.on('response', answer => { res.writeHead(answer.statusCode ?? 502, pass(answer.headers)); answer.pipe(res); });
      upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
      upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(upstream);
    } catch { if (!res.headersSent) res.writeHead(502); res.end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    hosts,
    add: (/** @type {string} */ host) => { hosts.add(host.toLowerCase()); },
    /** The route's address for a URL of an added host. @param {string} url */
    urlFor: url => { const target = new URL(url); return `http://127.0.0.1:${port}/${target.protocol.slice(0, -1)}/${target.host}${target.pathname}${target.search}`; },
    /** The URL the page asked for, from the route's address of it; any other URL as it is. @param {string} url */
    original: url => { const match = new RegExp(`^http://127\\.0\\.0\\.1:${port}/(https?)/(.*)$`).exec(url); return match ? `${match[1]}://${match[2]}` : url; },
    stop: () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve(undefined)); }),
  };
}
