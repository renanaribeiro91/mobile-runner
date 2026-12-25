import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { readFile } from 'node:fs/promises';
import { RunnerError, requireCondition } from '../../domain/errors/errors.mjs';
import { CONNECT_TIMEOUT_MS } from './http-download.constants.mjs';

function bypassProxy(url, noProxy = '') {
  return noProxy.split(',').some(raw => {
    const rule = raw.trim().toLowerCase();
    if (!rule) return false;
    if (rule === '*') return true;
    const host = url.hostname.toLowerCase();
    const [name, port] = rule.split(':');
    if (port && port !== (url.port || (url.protocol === 'https:' ? '443' : '80'))) return false;
    const domain = name.replace(/^\./, '');
    return host === domain || host.endsWith(`.${domain}`);
  });
}

/** A web page where a file was asked for: a notice of the network or of the site, not the file. */
export const isPage = response => /^text\/html\b/i.test(response.headers['content-type'] ?? '');

export async function readText(response, limit) {
  let text = '', count = 0;
  for await (const chunk of response) { count += chunk.length; requireCondition(count <= limit, 'TOOLCHAIN_INSTALL_FAILED'); text += chunk.toString('utf8'); }
  return text;
}

// Requests honor proxy and additional CA explicitly, including on Node 22.
export async function openDownload(urlString, { env = process.env, corporateCaFile, signal, allowLoopbackHttp = false, rangeStart, redirects = 0, connectTimeoutMs = CONNECT_TIMEOUT_MS } = {}) {
  // No total time limit: a slow link may take long; a stalled one is cut by the idle timeout of the request below.
  const url = new URL(urlString);
  requireCondition(!url.username && !url.password && !url.hash && (url.protocol === 'https:' || (allowLoopbackHttp && url.protocol === 'http:' && ['127.0.0.1', 'localhost', '::1'].includes(url.hostname))), 'TOOLCHAIN_INSTALL_FAILED');
  const caFile = corporateCaFile ?? env.NODE_EXTRA_CA_CERTS;
  // Corporate TLS inspection roots live in the OS store (macOS Keychain/Windows), not in Node's bundle.
  const system = typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : [];
  const ca = caFile || system.length ? [...tls.rootCertificates, ...system, ...(caFile ? [await readFile(caFile)] : [])] : undefined;
  const proxyValue = bypassProxy(url, env.NO_PROXY ?? env.no_proxy) ? '' : (env.HTTPS_PROXY ?? env.https_proxy ?? env.HTTP_PROXY ?? env.http_proxy ?? '');
  const proxy = proxyValue ? new URL(proxyValue) : null;
  if (proxy) requireCondition(['http:', 'https:'].includes(proxy.protocol), 'TOOLCHAIN_INSTALL_FAILED');
  let socket;
  if (proxy && url.protocol === 'https:') {
    socket = await new Promise((resolve, reject) => {
      const headers = { Host: `${url.hostname}:${url.port || 443}` };
      if (proxy.username || proxy.password) headers['Proxy-Authorization'] = `Basic ${Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64')}`;
      const request = (proxy.protocol === 'https:' ? https : http).request({ hostname: proxy.hostname, port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80), method: 'CONNECT', path: `${url.hostname}:${url.port || 443}`, headers, ca, signal });
      request.once('connect', (response, connection, head) => {
        if (response.statusCode !== 200 || head.length) { connection.destroy(); reject(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { status: response.statusCode })); return; }
        const secure = tls.connect({ socket: connection, servername: url.hostname, ca });
        secure.setTimeout(connectTimeoutMs, () => secure.destroy(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { timeout: true })));
        secure.once('secureConnect', () => { secure.setTimeout(0); resolve(secure); }); secure.once('error', reject);
      });
      request.setTimeout(connectTimeoutMs, () => request.destroy(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { timeout: true })));
      request.once('error', reject); request.end();
    });
  }
  if (proxy && url.protocol === 'http:') throw new RunnerError('TOOLCHAIN_INSTALL_FAILED');
  let agent;
  if (socket) {
    agent = new https.Agent({ ca });
    agent.createConnection = () => socket;
  }
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const options = { signal, ca, ...(agent ? { agent } : {}), ...(rangeStart ? { headers: { Range: `bytes=${rangeStart}-` } } : {}) };
    const request = client.get(url, options, response => {
      // Release assets and vendor CDNs answer with a redirect; each hop is checked like the first URL.
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location && redirects < 5) {
        response.resume();
        // A Location that is not an address would throw inside this handler, where nothing catches it.
        if (!URL.canParse(response.headers.location, url)) { reject(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { status: response.statusCode })); return; }
        resolve(openDownload(new URL(response.headers.location, url).href, { env, corporateCaFile, signal, allowLoopbackHttp, rangeStart, connectTimeoutMs, redirects: redirects + 1 }).catch(reject));
        return;
      }
      // A ranged request may be answered with 206 (resumed) or 200 (range ignored: the caller restarts); callers read statusCode.
      if (response.statusCode !== 200 && !(rangeStart && response.statusCode === 206)) { response.resume(); reject(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { status: response.statusCode, ...(isPage(response) ? { page: true } : {}) })); return; }
      resolve(response);
    });
    request.setTimeout(30000, () => request.destroy(new RunnerError('TOOLCHAIN_INSTALL_FAILED', { timeout: true })));
    request.once('error', reject);
  });
}
