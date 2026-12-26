// The app's own traffic: each request and reload channel of the device goes to the dev server on this Mac.
import http from 'node:http';
import net from 'node:net';
import { pipeline } from 'node:stream';
import { LOCALHOST } from '../../../../../shared/network/loopback.constants.mjs';
import { injectObserver } from '../../../domain/observed-page.mjs';
import { fastGzip, gzipHeaders, plainBody } from '../content/compress.mjs';
import { collectBody } from '../content/http-intake.mjs';
import { reloadChannelFailed, watchExchange } from '../observer/share-events.mjs';
import { READABLE } from './share-proxy.constants.mjs';

// The dev server checks Host and Origin (HMR WebSocket included): the proxy speaks for the device as localhost.
const upstreamHeaders = (req, targetPort) => ({ ...req.headers, host: `localhost:${targetPort}`, ...(req.headers.origin ? { origin: `http://localhost:${targetPort}` } : {}) });

/** The app's page with the observer script in it. */
function sendPage(response, res, exchange) {
  const chunks = [];
  response.on('data', chunk => chunks.push(chunk));
  // A page cut halfway never ends: the device hears it instead of waiting for the rest.
  response.on('close', () => { if (!response.complete) res.destroy(); });
  response.on('end', () => {
    const page = Buffer.from(injectObserver(Buffer.concat(chunks).toString('utf8')), 'utf8');
    const { 'content-length': _length, 'transfer-encoding': _chunked, etag: _etag, 'content-encoding': _encoding, ...kept } = response.headers;
    // Never from the WebView's cache: a page kept from an earlier session would boot against a route that does not know this device.
    res.writeHead(response.statusCode, { ...kept, 'content-length': page.length, 'cache-control': 'no-store' }).end(page);
    exchange.answered(response, undefined, 'página do app');
  });
}

/** Keeps what the Network list shows of an answer that goes straight through. */
function watchBody(response, exchange) {
  const readable = READABLE.test(String(response.headers['content-type'] ?? ''));
  const kept = readable ? collectBody(response) : null;
  response.on('end', () => {
    const body = kept?.fits() ? plainBody(kept.buffer(), response.headers['content-encoding']) : undefined;
    exchange.answered(response, body, body ? undefined : !readable ? 'arquivo do app' : !kept.fits() ? 'maior que 8 MB' : 'compactado em um formato que o Runner não lê');
  });
}

export function forwardRequest(req, res, { targetPort, observe, compress }) {
  const document = observe && /text\/html/.test(req.headers.accept ?? '');
  const headers = upstreamHeaders(req, targetPort);
  if (document) headers['accept-encoding'] = 'identity';
  const exchange = observe ? watchExchange(req, observe) : null;
  const upstream = http.request({ ...LOCALHOST, port: targetPort, method: req.method, path: req.url, headers }, response => {
    if (document && /text\/html/i.test(String(response.headers['content-type'] ?? ''))) return sendPage(response, res, exchange);
    const packed = compress ? gzipHeaders(req, response) : null;
    res.writeHead(response.statusCode, packed ?? response.headers);
    pipeline(packed ? [response, fastGzip(), res] : [response, res], () => {});
    if (exchange) watchBody(response, exchange);
  });
  // A device that gave up before the answer takes its request to the app's server with it; that is not a failure of the server.
  res.once('close', () => { if (!res.writableFinished) upstream.destroy(); });
  upstream.on('error', () => {
    if (res.destroyed) return;
    exchange?.failed();
    if (res.headersSent) res.destroy(); else res.writeHead(502).end();
  });
  req.pipe(upstream);
}

/** Dev-server HMR uses WebSocket upgrades: tunnel the raw bytes. */
export function tunnelUpgrade(req, socket, head, { targetPort, observe, track }) {
  const upstream = net.connect({ ...LOCALHOST, port: targetPort }, () => {
    const headers = Object.entries(upstreamHeaders(req, targetPort)).map(([key, value]) => `${key}: ${value}`);
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers.join('\r\n')}\r\n\r\n`);
    upstream.write(head); socket.pipe(upstream).pipe(socket);
    // `pipe` only passes a clean end on: a device that just drops takes the app's side with it, and the other way round.
    socket.once('close', () => upstream.destroy()); upstream.once('close', () => socket.destroy());
  });
  upstream.on('error', () => {
    observe?.onEvents([reloadChannelFailed(req)]);
    socket.destroy();
  });
  track(socket); track(upstream);
}
