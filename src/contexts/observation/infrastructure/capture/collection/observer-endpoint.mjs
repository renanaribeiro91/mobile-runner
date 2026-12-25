import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { MAX_BODY, MAX_EVENTS } from './observer-endpoint.constants.mjs';

/**
 * Where the observer baked into a packaged app reports while a session is open. Only the session's token path is read; anything else gets nothing.
 * `port` 0 (or a port in use) falls back to any free port.
 */
export async function startObserverEndpoint({ address, port = 0, token = randomBytes(18).toString('base64url'), onEvents }) {
  const path = `/__runner/observe/${token}`;
  let reports = 0;
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || (req.url ?? '') !== path) { res.writeHead(404).end(); return; }
    const chunks = []; let size = 0;
    req.on('data', chunk => { size += chunk.length; if (size <= MAX_BODY) chunks.push(chunk); });
    req.on('end', () => {
      try { const { events } = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (size <= MAX_BODY && Array.isArray(events)) { reports++; onEvents(events.slice(0, MAX_EVENTS)); } } catch { /* a report this endpoint does not read */ }
      res.writeHead(204).end();
    });
  });
  const listen = at => new Promise((resolve, reject) => { server.once('error', reject); server.listen(at, address, () => { server.off('error', reject); resolve(undefined); }); });
  try { await listen(port); } catch (error) { if (!port || error?.code !== 'EADDRINUSE') throw error; await listen(0); }
  const sockets = new Set();
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  return { port: server.address().port, token, path, reports: () => reports, stop: () => new Promise(resolve => { server.close(() => resolve()); for (const socket of sockets) socket.destroy(); }) };
}
