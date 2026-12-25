import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ownedPath, writePrivate } from '../../../../../shared/files/owned-paths.mjs';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { DIGEST } from '../../../../../shared/domain/values/digests.constants.mjs';

export async function startControl(session, onStop) {
  const token = randomBytes(32).toString('hex');
  const server = http.createServer((req, res) => {
    const supplied = Buffer.from(req.headers.authorization ?? ''); const expected = Buffer.from(`Bearer ${token}`);
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected) || req.headers.origin) { res.writeHead(403).end(); return; }
    if (req.method === 'GET' && req.url === '/status') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(session.state)); }
    else if (req.method === 'POST' && req.url === '/stop') { res.writeHead(202).end('{}'); setImmediate(() => { void onStop(); }); }
    else res.writeHead(404).end();
  });
  server.requestTimeout = 5000; server.headersTimeout = 5000; server.maxHeadersCount = 16;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try { await writePrivate(session.root, 'control.json', JSON.stringify({ id: session.state.id, port: server.address().port, token })); }
  catch (error) { server.close(); throw error; }
  return { async stop() { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
export async function contactSession(session, action) {
  requireCondition(['status', 'stop'].includes(action), 'COMMAND_INVALID');
  const control = JSON.parse(await readFile(await ownedPath(session.root, 'control.json', { existing: true }), 'utf8'));
  requireCondition(control.id === session.state.id && Number.isInteger(control.port) && control.port > 0 && control.port < 65536 && DIGEST.test(control.token), 'SESSION_OWNERSHIP_INVALID');
  const response = await fetch(`http://127.0.0.1:${control.port}/${action}`, { method: action === 'stop' ? 'POST' : 'GET', headers: { authorization: `Bearer ${control.token}` }, redirect: 'error', signal: AbortSignal.timeout(2000) });
  requireCondition(response.ok, 'PROCESS_OWNER_NOT_ATTACHED');
  return response.json();
}
