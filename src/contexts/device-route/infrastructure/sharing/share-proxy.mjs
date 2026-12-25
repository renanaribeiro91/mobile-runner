import http from 'node:http';
import net from 'node:net';
import { pipeline } from 'node:stream';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { shareEntryPath, shareUrl } from '../../domain/share.mjs';
import { SHARE_TTL_MS } from '../../domain/share.constants.mjs';
import { fastGzip, gzipHeaders, plainBody } from './compress.mjs';
import { lanAddress } from '../dns/endpoint-resolver.mjs';
import { injectObserver, reloadChannelScript } from '../../domain/observed-page.mjs';
import { AGENT_BELL_PATH, AGENT_SCRIPT_PATH, AGENT_WS_PATH, OBSERVE_REPORT_PATH, OBSERVE_SCRIPT_PATH } from '../../domain/observed-page.constants.mjs';
import { MAX_BODY, READABLE } from './share-proxy.constants.mjs';

const digest = value => createHash('sha256').update(value).digest();
const headerValues = headers => Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)]));
const sameSecret = (left, right) => timingSafeEqual(digest(left), digest(right));

// Dev servers bind `localhost`, which may be IPv6 only; a literal 127.0.0.1 upstream would be refused.
/**
 * Opt-in LAN exposure of a loopback dev server: a forwarding proxy bound to one LAN address on an
 * ephemeral port. Opening the tokened link authorizes that device by address, because Capacitor's
 * native proxy drops cookies; everyone else gets nothing. Expiry and revocation close every connection.
 * With `observe` (`{ onEvents, script }`), every request that passes is reported as an event (the DevTools collector's shape) and the HTML it serves carries a small script that
 * reports the page's console, errors and requests to other hosts back through the same route: the app is observed with nothing set on the device.
 * `servers` is shared by the routes of a session: the page of one reaches the reload channel of every one.
 * With `compress` the app's files travel in gzip: for a device reached over the air. What the Network list keeps is the answer as the server gave it.
 */
export async function startShareProxy({ targetPort, address = lanAddress(), ttlMs = SHARE_TTL_MS, onExpire = () => {}, token = randomBytes(24).toString('base64url'), advertise = address, port: listenPort = 0, devices = new Set(), hosts = new Set(), servers = new Map(), isOpen = () => true, observe = undefined, agent = undefined, trustedChannel = false, compress = false }) {
  requireCondition(Number.isInteger(targetPort) && targetPort > 0 && targetPort < 65536, 'SHARE_TARGET_INVALID');
  requireCondition(address && advertise, 'SHARE_NO_LAN_ADDRESS');
  const sockets = new Set();
  const agentSockets = new WebSocketServer({ noServer: true });
  const track = socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => socket.destroy()); };
  let requests = 0;
  let lastRequestAt = 0;
  // Address alone is not enough: Host and Origin must name this route (or a sibling route of the same session),
  // otherwise any page on an authorized machine could reach the dev server through DNS rebinding or a cross-site WebSocket.
  const own = new Set();
  // On a channel the Mac itself opened to the device (adb reverse, the iPhone's relay) every client is this Mac's loopback: the address tells nothing,
  // so it is not asked (a page restored from the WebView's cache, or an app reopened without its link, still passes); Host and Origin still are.
  const loopback = address => /^(?:127\.|::1$|::ffff:127\.)/.test(address ?? '');
  const refusal = req => !isOpen() ? 'a rota está fechada' : !own.has(req.headers.host ?? '') ? `o Host ${req.headers.host ?? '(vazio)'} não é desta rota`
    : req.headers.origin && !hosts.has(req.headers.origin.replace(/^http:\/\//, '')) ? `a origem ${req.headers.origin} não é desta sessão`
      : devices.has(req.socket.remoteAddress) || (trustedChannel && loopback(req.socket.remoteAddress)) ? '' : `o endereço ${req.socket.remoteAddress} não abriu o link desta sessão`;
  const authorized = req => !refusal(req);
  // A refused request is never silent: the Network list of the session shows it with why (address, Host, Origin), the link's token never.
  const refused = req => observe?.onEvents([{ kind: 'http', method: req.method, url: `http://${req.headers.host ?? ''}${(req.url ?? '').startsWith('/__share/') ? '/__share/…' : req.url}`, status: 403, durationMs: 0, failed: true,
    errorText: `Recusado pela rota do Runner: ${refusal(req) || 'link inválido'}.`, requestHeaders: headerValues({ ...req.headers }) }]);
  // The dev server checks Host and Origin (HMR WebSocket included): the proxy speaks for the device as localhost.
  const upstreamHeaders = req => ({ ...req.headers, host: `localhost:${targetPort}`, ...(req.headers.origin ? { origin: `http://localhost:${targetPort}` } : {}) });
  const server = http.createServer((req, res) => {
    if (sameSecret(req.url ?? '', shareEntryPath(token)) && own.has(req.headers.host ?? '')) {
      devices.add(req.socket.remoteAddress);
      res.writeHead(302, { location: '/', 'cache-control': 'no-store' }).end();
      return;
    }
    if (!authorized(req)) { refused(req); res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Link de compartilhamento inválido ou expirado.'); return; }
    const route = (req.url ?? '').split('?')[0];
    if (observe && route === OBSERVE_SCRIPT_PATH) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(`${reloadChannelScript(servers)}\n${observe.script}`); return; }
    if (observe && route === OBSERVE_REPORT_PATH && req.method === 'POST') {
      const chunks = []; let size = 0;
      req.on('data', chunk => { size += chunk.length; if (size <= MAX_BODY) chunks.push(chunk); });
      req.on('end', () => {
        try { const { events } = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (Array.isArray(events)) observe.onEvents(events.slice(0, 200)); } catch { /* a report this route does not read */ }
        res.writeHead(204).end();
      });
      return;
    }
    // The inspector's page agent (only when asked for): its script, the doorbell that makes the page load it, and its socket below.
    if (observe && route.startsWith('/__runner/agent/')) {
      if (!agent) { res.writeHead(404).end(); return; }
      if (route === AGENT_SCRIPT_PATH) { void agent.script().then(body => res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(body), () => res.writeHead(500).end()); return; }
      if (route === AGENT_BELL_PATH) { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); agent.ring(res); return; }
    }
    requests++; lastRequestAt = Date.now();
    const started = Date.now();
    const document = observe && /text\/html/.test(req.headers.accept ?? '');
    const headers = upstreamHeaders(req);
    if (document) headers['accept-encoding'] = 'identity';
    const requestBody = [];
    let requestSize = 0;
    if (observe) req.on('data', chunk => { requestSize += chunk.length; if (requestSize <= MAX_BODY) requestBody.push(chunk); });
    const report = (response, body, bodiesNotStored) => observe.onEvents([{ kind: 'http', method: req.method, url: `http://${req.headers.host}${req.url}`, status: response.statusCode, durationMs: Date.now() - started,
      requestHeaders: headerValues(req.headers), responseHeaders: headerValues(response.headers), mimeType: String(response.headers['content-type'] ?? '').split(';')[0] || undefined,
      ...(requestSize && requestSize <= MAX_BODY && READABLE.test(req.headers['content-type'] ?? '') ? { requestBody: { body: Buffer.concat(requestBody).toString('utf8') } } : {}),
      ...(body ? { responseBody: { body: body.toString('utf8') } } : {}), ...(bodiesNotStored ? { bodiesNotStored } : {}) }]);
    const upstream = http.request({ host: 'localhost', port: targetPort, method: req.method, path: req.url, headers }, response => {
      const type = String(response.headers['content-type'] ?? '');
      if (document && /text\/html/i.test(type)) {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        // A page cut halfway never ends: the device hears it instead of waiting for the rest.
        response.on('close', () => { if (!response.complete) res.destroy(); });
        response.on('end', () => {
          const page = Buffer.from(injectObserver(Buffer.concat(chunks).toString('utf8')), 'utf8');
          const { 'content-length': _length, 'transfer-encoding': _chunked, etag: _etag, 'content-encoding': _encoding, ...kept } = response.headers;
          // Never from the WebView's cache: a page kept from an earlier session would boot against a route that does not know this device.
          res.writeHead(response.statusCode, { ...kept, 'content-length': page.length, 'cache-control': 'no-store' }).end(page);
          report(response, undefined, 'página do app');
        });
        return;
      }
      const packed = compress ? gzipHeaders(req, response) : null;
      res.writeHead(response.statusCode, packed ?? response.headers);
      pipeline(packed ? [response, fastGzip(), res] : [response, res], () => {});
      if (!observe) return;
      const kept = []; let size = 0;
      const readable = READABLE.test(type);
      if (readable) response.on('data', chunk => { size += chunk.length; if (size <= MAX_BODY) kept.push(chunk); });
      response.on('end', () => {
        const body = readable && size <= MAX_BODY ? plainBody(Buffer.concat(kept), response.headers['content-encoding']) : undefined;
        report(response, body, body ? undefined : !readable ? 'arquivo do app' : size > MAX_BODY ? 'maior que 8 MB' : 'compactado em um formato que o Runner não lê');
      });
    });
    upstream.on('error', () => {
      // The app's server did not answer: the Network list says so, instead of the request vanishing.
      if (observe) observe.onEvents([{ kind: 'http', method: req.method, url: `http://${req.headers.host}${req.url}`, durationMs: Date.now() - started, failed: true, errorText: 'O servidor do app não respondeu.',
        requestHeaders: headerValues(req.headers), ...(requestSize && requestSize <= MAX_BODY && READABLE.test(req.headers['content-type'] ?? '') ? { requestBody: { body: Buffer.concat(requestBody).toString('utf8') } } : {}) }]);
      if (res.headersSent) res.destroy(); else res.writeHead(502).end();
    });
    req.pipe(upstream);
  });
  // Dev-server HMR uses WebSocket upgrades: tunnel the raw bytes.
  server.on('upgrade', (req, socket, head) => {
    if (!authorized(req)) { refused(req); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    if (agent && (req.url ?? '').split('?')[0] === AGENT_WS_PATH) { track(socket); agentSockets.handleUpgrade(req, socket, head, ws => agent.accept(ws)); return; }
    const upstream = net.connect(targetPort, 'localhost', () => {
      const headers = Object.entries(upstreamHeaders(req)).map(([key, value]) => `${key}: ${value}`);
      upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
      upstream.write(head); socket.pipe(upstream).pipe(socket);
      // `pipe` only passes a clean end on: a device that just drops takes the app's side with it, and the other way round.
      socket.once('close', () => upstream.destroy()); upstream.once('close', () => socket.destroy());
    });
    upstream.on('error', () => {
      observe?.onEvents([{ kind: 'http', method: req.method, url: `http://${req.headers.host}${req.url}`, durationMs: 0, failed: true, errorText: 'O servidor do app não respondeu ao canal de recarga.', requestHeaders: headerValues(req.headers) }]);
      socket.destroy();
    });
    track(socket); track(upstream);
  });
  server.on('connection', track);
  const bind = (host, at) => new Promise((resolve, reject) => { server.once('error', reject); server.listen(at, host, () => { server.off('error', reject); resolve(undefined); }); });
  // The preferred port only keeps a compiled app reusable: taken by another program, any free one serves.
  const listen = host => bind(host, listenPort).catch(error => { if (!listenPort || error?.code !== 'EADDRINUSE') throw error; return bind(host, 0); });
  try { await listen(address); }
  catch (error) { if (address !== '::' || !['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error?.code)) throw error; await listen('0.0.0.0'); }
  const { port } = server.address();
  for (const host of advertise === '127.0.0.1' ? [advertise, 'localhost'] : [advertise]) { own.add(`${host}:${port}`); hosts.add(`${host}:${port}`); }
  servers.set(targetPort, port);
  const url = shareUrl(advertise, port, token);
  const started = performance.now();
  let svg, text;
  try { [svg, text] = await Promise.all([QRCode.toString(url, { type: 'svg', margin: 1 }), QRCode.toString(url, { type: 'utf8' })]); }
  catch (error) { await new Promise(resolve => { server.close(() => resolve()); for (const socket of sockets) socket.destroy(); }); throw error; }
  const qrMs = Math.round(performance.now() - started);
  let timer;
  const stop = () => new Promise(resolve => { clearTimeout(timer); if (servers.get(targetPort) === port) servers.delete(targetPort); server.close(() => resolve()); for (const socket of sockets) socket.destroy(); });
  timer = setTimeout(() => { void stop().then(onExpire); }, ttlMs);
  timer.unref();
  return { url, qr: { svg, text }, qrMs, expiresAt: new Date(Date.now() + ttlMs).toISOString(), requests: () => requests, lastRequestAt: () => lastRequestAt, token, devices, hosts, stop };
}
