import http from 'node:http';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { shareUrl } from '../../../domain/share.mjs';
import { SHARE_TTL_MS } from '../../../domain/share.constants.mjs';
import { AGENT_WS_PATH } from '../../../domain/observed-page.constants.mjs';
import { lanAddress } from '../../dns/endpoint-resolver.mjs';
import { connectionsOf, listenOn } from '../content/http-intake.mjs';
import { forwardRequest, tunnelUpgrade } from './share-forward.mjs';
import { createShareGuard } from './share-guard.mjs';
import { serveObserverRoute } from '../observer/share-observer-routes.mjs';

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
  const agentSockets = new WebSocketServer({ noServer: true });
  let requests = 0;
  let lastRequestAt = 0;
  const own = new Set();
  const guard = createShareGuard({ token, trustedChannel, devices, hosts, own, isOpen, observe });
  const server = http.createServer((req, res) => {
    if (guard.entered(req)) { res.writeHead(302, { location: '/', 'cache-control': 'no-store' }).end(); return; }
    if (!guard.authorized(req)) { guard.refused(req); res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Link de compartilhamento inválido ou expirado.'); return; }
    if (serveObserverRoute(req, res, { observe, agent, servers })) return;
    requests++; lastRequestAt = Date.now();
    forwardRequest(req, res, { targetPort, observe, compress });
  });
  const connections = connectionsOf(server);
  server.on('upgrade', (req, socket, head) => {
    if (!guard.authorized(req)) { guard.refused(req); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    if (agent && (req.url ?? '').split('?')[0] === AGENT_WS_PATH) { connections.track(socket); agentSockets.handleUpgrade(req, socket, head, ws => agent.accept(ws)); return; }
    tunnelUpgrade(req, socket, head, { targetPort, observe, track: connections.track });
  });
  // The preferred port only keeps a compiled app reusable.
  try { await listenOn(server, address, listenPort); }
  catch (error) { if (address !== '::' || !['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error?.code)) throw error; await listenOn(server, '0.0.0.0', listenPort); }
  const { port } = server.address();
  for (const host of advertise === '127.0.0.1' ? [advertise, 'localhost'] : [advertise]) { own.add(`${host}:${port}`); hosts.add(`${host}:${port}`); }
  servers.set(targetPort, port);
  const url = shareUrl(advertise, port, token);
  const started = performance.now();
  let svg, text;
  try { [svg, text] = await Promise.all([QRCode.toString(url, { type: 'svg', margin: 1 }), QRCode.toString(url, { type: 'utf8' })]); }
  catch (error) { await connections.close(); throw error; }
  const qrMs = Math.round(performance.now() - started);
  let timer;
  const stop = () => { clearTimeout(timer); if (servers.get(targetPort) === port) servers.delete(targetPort); return connections.close(); };
  timer = setTimeout(() => { void stop().then(onExpire); }, ttlMs);
  timer.unref();
  return { url, qr: { svg, text }, qrMs, expiresAt: new Date(Date.now() + ttlMs).toISOString(), requests: () => requests, lastRequestAt: () => lastRequestAt, token, devices, hosts, stop };
}
