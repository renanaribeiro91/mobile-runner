// The UI tests open the renderer the package ships: the built `dist/` served as it is (npm run test:ui builds it first), never a dev server that would run source the package does not carry.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

/** Same shape the specs used from Vite (`listen`, `resolvedUrls.local[0]`, `close`), over the built bundle. */
export async function createServer() {
  await stat(path.join(dist, 'index.html')).catch(() => { throw new Error('dist/ não existe: rode npm run build antes dos testes de UI.'); });
  const server = http.createServer(async (request, response) => {
    const file = path.join(dist, decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname).replace(/^\/$/, '/index.html'));
    if (!file.startsWith(dist + path.sep)) { response.writeHead(404).end(); return; }
    try { response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(await readFile(file)); } catch { response.writeHead(404).end(); }
  });
  const resolvedUrls = { local: [''] };
  return {
    resolvedUrls,
    listen: () => new Promise(resolve => server.listen(0, '127.0.0.1', () => { resolvedUrls.local[0] = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`; resolve(undefined); })),
    close: () => new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve(undefined)); }),
  };
}
