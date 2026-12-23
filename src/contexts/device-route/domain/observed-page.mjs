/** Where the route of a session serves what observes the page, and receives what the page reports. */
export const OBSERVE_SCRIPT_PATH = '/__runner/observe.js';
export const OBSERVE_REPORT_PATH = '/__runner/observe';
export const AGENT_SCRIPT_PATH = '/__runner/agent/script.js';
export const AGENT_BELL_PATH = '/__runner/agent/bell';
export const AGENT_WS_PATH = '/__runner/agent/ws';

/** The HTML with the observer script as the first thing in the page, so it runs before the app's own scripts. */
export function injectObserver(html) {
  const tag = `<script src="${OBSERVE_SCRIPT_PATH}"></script>`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? html.slice(0, doctype[0].length) + tag + html.slice(doctype[0].length) : tag + html;
}

/**
 * A dev server may tell its page to open the reload channel at the computer's own `localhost`: on a device that name is the device. The page opens it through the route it came from.
 * @param {Iterable<[number, number]>} servers the port of each server of the session and the port of its route
 */
export const reloadChannelScript = servers => `(function () {
  var routes = ${JSON.stringify(Object.fromEntries(servers))};
  function routed(url) {
    try {
      var at = new URL(url, location.href);
      if (!routes[at.port] || !/^(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1?\\])$/.test(at.hostname)) return url;
      at.port = routes[at.port]; at.hostname = location.hostname;
      return at.href;
    } catch (e) { return url; }
  }
  ['WebSocket', 'EventSource'].forEach(function (name) {
    if (!window[name]) return;
    var channel = new Proxy(window[name], { construct: function (target, args, made) { return Reflect.construct(target, [routed(args[0])].concat([].slice.call(args, 1)), made === channel ? target : made); } });
    window[name] = channel;
  });
})();`;
