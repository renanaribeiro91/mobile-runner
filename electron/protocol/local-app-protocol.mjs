// @ts-check
import { readFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { APP_CSP } from './local-app-protocol.constants.mjs';

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2' };

/** Serve only shipped UI assets, without granting renderer access to file://. */
export function createAppProtocolHandler(distRoot) {
  return async request => {
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    try {
      const url = new URL(request.url);
      const name = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
      if (url.protocol !== 'runner:' || url.host !== 'app' || url.username || url.password ||
        name.includes('\\') || name.includes('\0') || name.slice(1).split('/').some(part => !part || part === '.' || part === '..')) {
        return new Response(null, { status: 404 });
      }
      const root = await realpath(distRoot);
      const file = path.resolve(root, `.${name}`);
      const relative = path.relative(root, file);
      const type = mime[path.extname(file)];
      if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) || !type ||
        !(await lstat(file)).isFile() || await realpath(file) !== file) return new Response(null, { status: 404 });
      return new Response(request.method === 'HEAD' ? null : await readFile(file), {
        headers: { 'Content-Type': type, 'Content-Security-Policy': APP_CSP, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
      });
    } catch { return new Response(null, { status: 404 }); }
  };
}
