// What the Runner's own small servers (the shared route and the packaged app's report address) take from a request and keep of a connection.
import { MAX_BODY, MAX_EVENTS } from './http-intake.constants.mjs';

/** Keeps a stream's bytes up to `MAX_BODY`; past it only the size goes on counting. */
export function collectBody(stream) {
  const chunks = [];
  let size = 0;
  stream.on('data', chunk => { size += chunk.length; if (size <= MAX_BODY) chunks.push(chunk); });
  return { size: () => size, fits: () => size <= MAX_BODY, buffer: () => Buffer.concat(chunks) };
}

/** Reads one report of the observer script and answers 204; `onEvents` hears the events of a report that can be read. */
export function receiveReport(req, res, onEvents) {
  const body = collectBody(req);
  req.on('end', () => {
    try { const { events } = JSON.parse(body.buffer().toString('utf8')); if (body.fits() && Array.isArray(events)) onEvents(events.slice(0, MAX_EVENTS)); } catch { /* a report that cannot be read */ }
    res.writeHead(204).end();
  });
}

/** Listens on `port`; taken by another program, any free one serves. */
export async function listenOn(server, host, port) {
  const bind = at => new Promise((resolve, reject) => { server.once('error', reject); server.listen(at, host, () => { server.off('error', reject); resolve(undefined); }); });
  try { await bind(port); } catch (error) { if (!port || error?.code !== 'EADDRINUSE') throw error; await bind(0); }
}

/** Every connection of a server, so closing it ends them too instead of waiting for them. */
export function connectionsOf(server) {
  const sockets = new Set();
  const track = socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => socket.destroy()); };
  server.on('connection', track);
  return { track, close: () => new Promise(resolve => { server.close(() => resolve()); for (const socket of sockets) socket.destroy(); }) };
}
