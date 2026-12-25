// @ts-check
import { agentCss } from '../elements/agent-css.mjs';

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
