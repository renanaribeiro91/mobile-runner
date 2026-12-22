// @ts-check
import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WebSocketServer } from 'ws';

// The page's console, network and log stream live in the session's Logs, not in the inspector: an app that logs and requests a lot would
// otherwise make the inspector's frontend process hundreds of events a second it never shows.
const LOGS_ONLY = /^(Network|Log|Audits)\.|^Runtime\.(consoleAPICalled|exceptionThrown|exceptionRevoked)$/;
/** @param {string} method */
export const forInspector = method => !LOGS_ONLY.test(method);

/**
 * A page the inspector talks to, whatever carries it: `command` answers like DevTools' own connection and `subscribe` hears the page's events.
 * @typedef {{ command(method: string, params?: object, sessionId?: string): Promise<any>, subscribe(handler: (method: string, params: any, sessionId?: string) => void): () => void }} PageLink
 */

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.map': 'application/json', '.avif': 'image/avif', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8' };
/** Documentation hosts the frontend links to; the Runner hides those links instead of opening them outside. */
const DOC_LINKS = ['developer.chrome.com', 'web.dev', 'chromestatus.com', 'goo.gle', 'developer.mozilla.org', 'spec.whatwg.org', 'w3.org', 'crbug.com'];
const sameSecret = (/** @type {string} */ left, /** @type {string} */ right) => {
  const a = createHash('sha256').update(left).digest(); const b = createHash('sha256').update(right).digest();
  return timingSafeEqual(a, b);
};

/**
 * Serves the packaged DevTools frontend to the window that shows it and relays its protocol messages to one session's page, over loopback with a secret
 * path per inspector. The server exists only while some inspector is open; the page link is attached only while a frontend is connected.
 * @param {{ assetsDir: string, host?: string, onInspectMode?: (sessionId: string, on: boolean) => void }} options
 */
export function createInspectorHub({ assetsDir, host = '127.0.0.1', onInspectMode = () => {} }) {
  /** @type {Map<string, { sessionId: string, link: PageLink, socket?: any, detach?: () => void, listen?: () => void }>} */
  const open = new Map();
  /** @type {http.Server | undefined} */
  let server;
  /** @type {Promise<number> | undefined} */
  let starting;
  const sockets = new Set();
  const wss = new WebSocketServer({ noServer: true });
  const entryOf = (/** @type {string} */ token) => [...open.entries()].find(([known]) => sameSecret(known, token))?.[1];

  const csp = (/** @type {number} */ port, /** @type {string} */ hashes) => [`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'${hashes}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`, `font-src 'self' data:`,
    `connect-src 'self' ws://${host}:${port}`, `worker-src 'self' blob:`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors runner://app http://localhost:* http://127.0.0.1:*`].join('; ');

  async function serve(/** @type {http.IncomingMessage} */ req, /** @type {http.ServerResponse} */ res, /** @type {number} */ port) {
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);
    const [, token = '', area, ...rest] = url.pathname.split('/');
    if (req.headers.host !== `${host}:${port}` || !entryOf(token) || area !== 'ui' || req.method !== 'GET') { res.writeHead(404).end(); return; }
    let file;
    try { file = path.normalize(path.join(assetsDir, ...rest.map(decodeURIComponent))); } catch { res.writeHead(404).end(); return; }
    if (!file.startsWith(assetsDir + path.sep)) { res.writeHead(404).end(); return; }
    try {
      let body = await readFile(file);
      // The frontend offers to switch to the browser's language on every fresh origin: the Runner answers that once, before it loads, so nobody has to click it away.
      if (path.basename(file) === 'chii_app.html') body = Buffer.from(body.toString('utf8').replace(/<html[^>]*>/i, tag => `${tag}<script>try{localStorage.setItem('disableLocaleInfoBar','true');var theme=new URLSearchParams(location.search).get('theme');if(theme)localStorage.setItem('uiTheme',JSON.stringify(theme==='dark'?'dark':'default'))}catch(e){}
// The Runner shows one flat tab per tool, so the frontend's own top tab strip (and the "more tabs" button) is hidden, but the select-an-element button stays; the panel to show comes in the address (panel=).
// Links to documentation sites (Learn more) are hidden everywhere: they would leave the Runner.
function theme_css(){try{var t=JSON.parse(new URLSearchParams(location.search).get('tokens')||'null');if(!t)return '';var v={'--color-background':t.base,'--color-background-elevation-0':t.base,'--color-background-elevation-1':t.panel,'--color-background-elevation-2':t.raised,'--color-background-highlight':t.selected,'--color-details-hairline':t.line,'--color-details-hairline-light':t.line,'--color-text-primary':t.text,'--color-text-secondary':t.muted,'--sys-color-base':t.base,'--sys-color-base-container':t.panel,'--sys-color-cdt-base-container':t.panel,'--sys-color-surface':t.base,'--sys-color-surface1':t.panel,'--sys-color-surface2':t.raised,'--sys-color-surface3':t.raised,'--sys-color-surface-variant':t.panel,'--sys-color-neutral-container':t.panel,'--sys-color-neutral-outline':t.line,'--sys-color-divider':t.line,'--sys-color-outline':t.line,'--sys-color-on-surface':t.text,'--sys-color-on-surface-subtle':t.muted,'--sys-color-tonal-container':t.selected,'--sys-color-state-hover-on-subtle':t.selected,'--sys-color-primary':t.accent};return 'html:root,:host{'+Object.keys(v).map(function(k){return k+':'+v[k]+'!important'}).join(';')+'}body{background:'+t.base+'!important}';}catch(e){return '';}}
(function(){var docs=${JSON.stringify(DOC_LINKS)}.map(function(host){return 'x-link[href*="'+host+'"],a[href*="'+host+'"]';}).join(',')+'{display:none!important}';var css=':host(.main-tabbed-pane) .tabbed-pane-header-contents,:host(.main-tabbed-pane) .tabbed-pane-right-toolbar{display:none!important}:host(.main-tabbed-pane) .tabbed-pane-header{min-height:0;border:0}[aria-label="Toggle screencast"]{display:none!important}#tab-navigator-overrides,#tab-navigator-contentScripts,#tab-navigator-snippets{display:none!important}'+docs;var attach=Element.prototype.attachShadow;Element.prototype.attachShadow=function(init){var root=attach.call(this,init);var style=document.createElement('style');style.textContent=css+theme_css();root.appendChild(style);return root;};var top=document.createElement('style');top.textContent=docs+theme_css();document.documentElement.appendChild(top);})();</script>`));
      const type = /** @type {Record<string, string>} */ (MIME)[path.extname(file)] ?? 'application/octet-stream';
      let hashes = '';
      if (type.startsWith('text/html')) {
        const inline = [...body.toString('utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(match => ` 'sha256-${createHash('sha256').update(match[1]).digest('base64')}'`);
        hashes = inline.join('');
      }
      res.writeHead(200, { 'content-type': type, 'content-security-policy': csp(port, hashes), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }).end(body);
    } catch { res.writeHead(404).end(); }
  }

  function attach(/** @type {{ sessionId: string, link: PageLink, socket?: any, detach?: () => void, listen?: () => void }} */ entry, /** @type {import('ws').WebSocket} */ socket) {
    entry.socket?.close();
    entry.detach?.();
    entry.socket = socket;
    const send = (/** @type {object} */ message) => { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message)); };
    entry.listen = () => { entry.detach = entry.link.subscribe((method, params, sessionId) => { if (forInspector(method)) send({ method, params, ...(sessionId ? { sessionId } : {}) }); }); };
    entry.listen();
    socket.on('error', () => socket.terminate());
    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(String(raw)); } catch { return; }
      if (typeof message?.id !== 'number' || typeof message.method !== 'string') return;
      // The frontend's own "select an element" arrow: on a device the pointer is over the mirrored screen, not the page, so the Runner's picking takes it.
      if (message.method === 'Overlay.setInspectMode') onInspectMode(entry.sessionId, message.params?.mode !== 'none');
      entry.link.command(message.method, message.params, message.sessionId).then(
        result => send({ id: message.id, result: result ?? {}, ...(message.sessionId ? { sessionId: message.sessionId } : {}) }),
        error => send({ id: message.id, error: { code: -32000, message: String(error?.message ?? error?.code ?? 'failed') }, ...(message.sessionId ? { sessionId: message.sessionId } : {}) }));
    });
    socket.on('close', () => { if (entry.socket === socket) { entry.detach?.(); entry.detach = undefined; entry.socket = undefined; } });
  }

  function start() {
    starting ??= new Promise((resolve, reject) => {
      const created = http.createServer((req, res) => { void serve(req, res, /** @type {any} */ (created.address()).port); });
      created.on('upgrade', (req, socket, head) => {
        const port = /** @type {any} */ (created.address()).port;
        const [, token = '', area] = new URL(req.url ?? '/', `http://${host}:${port}`).pathname.split('/');
        const entry = entryOf(token);
        if (req.headers.host !== `${host}:${port}` || (req.headers.origin && req.headers.origin !== `http://${host}:${port}`) || !entry || area !== 'ws') { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
        wss.handleUpgrade(req, socket, head, ws => attach(entry, ws));
      });
      created.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
      created.once('error', reject);
      created.listen(0, host, () => { server = created; resolve(/** @type {any} */ (created.address()).port); });
    });
    return starting;
  }

  async function stopServer() {
    const current = server; server = undefined; starting = undefined;
    if (!current) return;
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => current.close(() => resolve(undefined)));
  }

  return {
    /**
     * Opens the inspector of a session on its page and returns the address the window loads. Asking again for the same page gives the same address and leaves the frontend
     * connected (two asks at once, or one after the agent connects, must not close the frontend that the other one loaded); a different page gets a new address.
     * @param {string} sessionId @param {PageLink} link
     */
    async open(sessionId, link) {
      const port = await start();
      const addressOf = (/** @type {string} */ token) => ({ url: `http://${host}:${port}/${token}/ui/chii_app.html?ws=${host}:${port}/${token}/ws` });
      for (const [token, entry] of open) if (entry.sessionId === sessionId) {
        if (entry.link === link) return addressOf(token);
        entry.detach?.(); entry.socket?.close(); open.delete(token);
      }
      const token = randomBytes(24).toString('base64url');
      open.set(token, { sessionId, link });
      return addressOf(token);
    },
    /** @param {string} sessionId */
    async close(sessionId) {
      for (const [token, entry] of open) if (entry.sessionId === sessionId) { entry.detach?.(); entry.socket?.close(); open.delete(token); }
      if (!open.size) await stopServer();
    },
    /**
     * Stops hearing the page while the inspector is out of sight (the frontend stays connected, only its feed stops) and, coming back, hears it again and tells the frontend
     * to read the document anew, since it missed what changed meanwhile. @param {string} sessionId @param {boolean} paused
     */
    pause(sessionId, paused) {
      for (const entry of open.values()) {
        if (entry.sessionId !== sessionId || !entry.socket) continue;
        if (paused) { entry.detach?.(); entry.detach = undefined; }
        else if (!entry.detach) { entry.listen?.(); if (entry.socket.readyState === entry.socket.OPEN) entry.socket.send(JSON.stringify({ method: 'DOM.documentUpdated', params: {} })); }
      }
    },
    /** Says something to the frontend as if the page had (an event of the protocol); false when no frontend is connected. @param {string} sessionId @param {string} method @param {object} params */
    push(sessionId, method, params) {
      for (const entry of open.values()) if (entry.sessionId === sessionId && entry.socket && entry.socket.readyState === entry.socket.OPEN) { entry.socket.send(JSON.stringify({ method, params })); return true; }
      return false;
    },
    isOpen: (/** @type {string} */ sessionId) => [...open.values()].some(entry => entry.sessionId === sessionId),
    async closeAll() { for (const entry of open.values()) { entry.detach?.(); entry.socket?.close(); } open.clear(); await stopServer(); },
  };
}
