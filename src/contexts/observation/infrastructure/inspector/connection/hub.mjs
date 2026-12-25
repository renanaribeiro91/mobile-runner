// @ts-check
import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createFrontendFiles } from './frontend-files.mjs';
import { LOGS_ONLY } from './hub.constants.mjs';

/** @param {string} method */
export const forInspector = method => !LOGS_ONLY.test(method);

/**
 * A page the inspector talks to, whatever carries it: `command` answers like DevTools' own connection and `subscribe` hears the page's events.
 * @typedef {{ command(method: string, params?: object, sessionId?: string): Promise<any>, subscribe(handler: (method: string, params: any, sessionId?: string) => void): () => void }} PageLink
 */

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
  const serve = createFrontendFiles({ assetsDir, host, known: token => Boolean(entryOf(token)) });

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
      // A server that could not listen is tried again on the next ask.
      created.once('error', error => { starting = undefined; reject(error); });
      created.listen(0, host, () => { server = created; resolve(/** @type {any} */ (created.address()).port); });
    });
    return starting;
  }

  async function stopServer() {
    // A server still starting has nothing to close yet: waited for, and kept if an inspector was asked for meanwhile.
    await starting?.catch(() => {});
    if (open.size) return;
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
      let token = [...open].find(([, entry]) => entry.sessionId === sessionId && entry.link === link)?.[0];
      if (!token) {
        for (const [known, entry] of open) if (entry.sessionId === sessionId) { entry.detach?.(); entry.socket?.close(); open.delete(known); }
        // Kept before the server is up: another session closing meanwhile must see that the server is still wanted.
        token = randomBytes(24).toString('base64url');
        open.set(token, { sessionId, link });
      }
      const port = await start();
      return { url: `http://${host}:${port}/${token}/ui/chii_app.html?ws=${host}:${port}/${token}/ws` };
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
