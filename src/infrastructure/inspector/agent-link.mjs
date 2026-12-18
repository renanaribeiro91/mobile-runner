// @ts-check
import { agentCss } from './agent-css.mjs';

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

/** The most one agent message may carry. WebKit serializes every frame the page sends over a WebSocket once its network inspector listens: a huge one takes the page down. */
export const AGENT_MESSAGE_LIMIT = 1024 * 1024;
/** The longest text one field of an agent message keeps: node text, attribute values, console objects, script sources and bodies come with their size instead of whole. */
export const AGENT_FIELD_LIMIT = 64 * 1024;

/** What the page runs once loaded: the CDP agent, connected back to the route that served it (the `__chobitsu-hide__` mark keeps the agent's own socket out of its network hook: every frame it sent was reported as a network event, which was sent as a frame, without end). A message over the limit first loses the tail of its long texts (marked with their size), and a list of child nodes the nodes past the limit (one line says how many); one that is still over never leaves the page: a command gets an error that says how big its answer was, an event is dropped, and the session log tells why, once per method. @param {string} agentSource the packaged agent (chobitsu) */
export const agentPage = agentSource => `;(function () {
  // The page may define its own module, exports or define (a bundler or AMD loader): the UMD bundle then registers there and the global never appears. It runs with its own.
  var define = undefined, module = { exports: {} }, exports = module.exports;
  ${agentSource}
  if (module.exports && module.exports.setOnMessage) window.chobitsu = module.exports;
  ${agentCss}
})();
;(function () {
  if (window.__runnerAgent) { window.__runnerAgent.connect(); return; }
  var socket, asked = {}, warned = {};
  function megabytes(size) { return (size / 1048576).toFixed(1).replace('.', ',') + ' MB'; }
  function shorten(value) {
    if (typeof value === 'string') return value.length > ${AGENT_FIELD_LIMIT} ? value.slice(0, ${AGENT_FIELD_LIMIT}) + '… [truncado: ' + megabytes(value.length) + ' no total]' : value;
    if (value && typeof value === 'object') for (var key in value) value[key] = shorten(value[key]);
    return value;
  }
  function bytes(message) {
    try { return unescape(encodeURIComponent(message)).length; } catch (e) { return message.length * 3; }
  }
  function over(message) {
    if (message.length > ${AGENT_MESSAGE_LIMIT}) return true;
    return message.length * 3 > ${AGENT_MESSAGE_LIMIT} && bytes(message) > ${AGENT_MESSAGE_LIMIT};
  }
  function refuse(message, id, method) {
    if (!warned[method || '']) { warned[method || ''] = true; console.warn('[Runner] O inspetor recusou uma resposta de ' + megabytes(message.length) + (method ? ' (' + method + ')' : '') + ': passa do limite de ' + megabytes(${AGENT_MESSAGE_LIMIT}) + '. Peça menos dados ao app.'); }
    return id ? JSON.stringify({ id: Number(id[1]), error: { code: -32000, message: 'MESSAGE_TOO_LARGE', data: { method: method, size: message.length } } }) : '';
  }
  function omit(value, size) {
    var nodes = value.params && value.params.nodes;
    if (!Array.isArray(nodes) || nodes.length < 2) return value;
    var kept = Math.max(1, Math.floor(nodes.length * ${AGENT_MESSAGE_LIMIT} * 0.9 / size));
    value.params.nodes = nodes.slice(0, kept).concat([{ nodeId: -1, nodeType: 3, nodeName: '#text', nodeValue: '… ' + (nodes.length - kept) + ' elementos omitidos: o inspetor mostra um trecho por vez', childNodeCount: 0 }]);
    return value;
  }
  function fit(message, id, method) {
    try {
      var value = shorten(JSON.parse(message)), short = JSON.stringify(value);
      if (over(short)) short = JSON.stringify(omit(value, bytes(short)));
      if (!over(short)) return short;
    } catch (e) {}
    return refuse(message, id, method);
  }
  function connect() {
    if (socket && socket.readyState < 2) return;
    socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/__runner/agent/ws?__chobitsu-hide__=true');
    socket.onopen = function () {
      chobitsu.setOnMessage(function (message) {
        var id = /^[{]"id":([0-9]+),/.exec(message.slice(0, 32)), method = id ? asked[id[1]] : (/^[{]"method":"([^"]+)"/.exec(message.slice(0, 96)) || [])[1];
        if (id) delete asked[id[1]];
        if (over(message)) message = fit(message, id, method);
        if (message) try { socket.send(message); } catch (e) {}
      });
    };
    socket.onmessage = function (event) {
      var text = String(event.data);
      try { var command = JSON.parse(text); if (typeof command.id === 'number') asked[command.id] = command.method; } catch (e) {}
      chobitsu.sendRawMessage(text);
    };
  }
  window.__runnerAgent = { connect: connect };
  connect();
})();`;
