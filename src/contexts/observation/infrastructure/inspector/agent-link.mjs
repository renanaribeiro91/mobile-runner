// @ts-check

const COMMAND_TIMEOUT_MS = 20000;
const ALIVE_PROBE_MS = 4000;
/** A page heard from this recently needs no probe. */
const HEARD_FRESH_MS = 3000;

/**
 * A page link over a WebSocket that carries raw protocol messages (the injected agent): commands get ids of their own and are answered by them,
 * everything else is an event.
 * @param {{ send(data: string): void, on(event: string, handler: (...args: any[]) => void): void, close(): void, terminate(): void }} socket
 * @param {number} [timeoutMs] how long a command may wait for its answer
 * @returns {import('./hub.mjs').PageLink & { closed: Promise<void>, alive: () => Promise<boolean>, drop: () => void }}
 */
export function linkFromSocket(socket, timeoutMs = COMMAND_TIMEOUT_MS) {
  /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const waiting = new Map();
  const handlers = new Set();
  let next = 0;
  const closed = new Promise(resolve => socket.on('close', () => { for (const call of waiting.values()) call.reject(new Error('CDP_DISCONNECTED')); waiting.clear(); resolve(undefined); }));
  // A frame over the size limit raises 'error' on the socket: without a listener it would end the core, and the session with it.
  socket.on('error', () => socket.terminate());
  let heardAt = Date.now();
  socket.on('message', raw => {
    heardAt = Date.now();
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (typeof message?.id === 'number') {
      const call = waiting.get(message.id); waiting.delete(message.id);
      if (message.error) call?.reject(new Error(String(message.error.message ?? 'failed'))); else call?.resolve(message.result);
    } else if (typeof message?.method === 'string') for (const handler of [...handlers]) { try { handler(message.method, message.params); } catch { /* one listener failing must not starve the others */ } }
  });
  // A page that never answers (a method its agent does not know, a page that froze) ends the call instead of holding the window's request until its own timeout.
  const call = (/** @type {string} */ method, /** @type {object | undefined} */ params, /** @type {number} */ limit) => new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('PAGE_TIMEOUT')); }, limit);
      waiting.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      try { socket.send(JSON.stringify({ id, method, ...(params ? { params } : {}) })); } catch (error) { clearTimeout(timer); waiting.delete(id); reject(/** @type {Error} */ (error)); }
  });
  return {
    closed,
    command: (method, params) => call(method, params, timeoutMs),
    /** Whether the page behind this socket still answers: a socket whose page was closed or suspended stays open on this side and answers nothing. */
    alive: () => Date.now() - heardAt < HEARD_FRESH_MS ? Promise.resolve(true) : call('Runtime.evaluate', { expression: '1' }, ALIVE_PROBE_MS).then(() => true, () => false),
    drop: () => socket.terminate(),
    subscribe: handler => { handlers.add(handler); return () => { handlers.delete(handler); }; },
  };
}

/**
 * The injected agent of one session's page: the script the route serves, the doorbell that makes the page load it, and the link once it connects.
 * The page loads the agent only when `want()` rings the doorbell, so a closed inspector costs the app one idle connection.
 * @param {{ source: () => Promise<string> }} deps
 */
export function createAgentRegistry({ source }) {
  /** @type {Set<{ write(chunk: string): void }>} */
  const bells = new Set();
  /** @type {ReturnType<typeof linkFromSocket> | undefined} */
  let link;
  /** @type {Set<() => void>} */
  const waiting = new Set();
  let wanted = false;
  /** @type {Set<(state: 'lost' | 'connected') => void>} */
  const observers = new Set();
  const tell = (/** @type {'lost' | 'connected'} */ state) => { for (const observer of [...observers]) { try { observer(state); } catch { /* one observer failing must not starve the others */ } } };
  return {
    /** Hears the page's agent connect and drop (an app restart or reload drops it): the window reopens the inspector when it is back. @param {(state: 'lost' | 'connected') => void} observer */
    observe(observer) { observers.add(observer); return () => { observers.delete(observer); }; },
    script: source,
    /** The page's long-lived signal request: rings at once if someone already wants the agent. @param {{ write(chunk: string): void, on(event: string, handler: () => void): void }} response */
    ring(response) {
      bells.add(response); response.on('close', () => bells.delete(response));
      response.write(': ok\n\n');
      if (wanted && !link) response.write('data: load\n\n');
    },
    /** @param {Parameters<typeof linkFromSocket>[0]} socket */
    accept(socket) {
      const current = linkFromSocket(socket);
      const previous = link;
      link = current;
      previous?.drop();
      for (const done of waiting) done();
      tell('connected');
      void current.closed.then(() => { if (link === current) { link = undefined; tell('lost'); } });
    },
    /** Rings the doorbell and waits for the agent to connect. @param {number} [timeoutMs] @returns {Promise<import('./hub.mjs').PageLink | undefined>} */
    async want(timeoutMs = 10000) {
      wanted = true;
      // A page that was closed or suspended leaves its socket open here: the link is trusted only while its page answers, otherwise the page is asked to connect again.
      if (link) { if (await link.alive()) return link; const dead = link; link = undefined; dead.drop(); }
      for (const bell of bells) bell.write('data: load\n\n');
      return new Promise(resolve => {
        const done = () => { clearTimeout(timer); waiting.delete(done); resolve(link); };
        const timer = setTimeout(done, timeoutMs);
        waiting.add(done);
      });
    },
    link: () => link,
    /** Whether a page is holding the doorbell: with none, no page of the app has reached the route (or its connection dropped). */
    listening: () => bells.size > 0,
    release() { wanted = false; },
  };
}
