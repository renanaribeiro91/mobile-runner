import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { connectionsOf, listenOn, receiveReport } from '../../../../../device-route/infrastructure/sharing/content/http-intake.mjs';

/**
 * Where the observer baked into a packaged app reports while a session is open. Only the session's token path is read; anything else gets nothing.
 * `port` 0 (or a port in use) falls back to any free port.
 */
export async function startObserverEndpoint({ address, port = 0, token = randomBytes(18).toString('base64url'), onEvents }) {
  const path = `/__runner/observe/${token}`;
  let reports = 0;
  const server = http.createServer((req, res) => {
    if (req.method !== 'POST' || (req.url ?? '') !== path) { res.writeHead(404).end(); return; }
    receiveReport(req, res, events => { reports++; onEvents(events); });
  });
  const connections = connectionsOf(server);
  await listenOn(server, address, port);
  return { port: server.address().port, token, path, reports: () => reports, stop: connections.close };
}
