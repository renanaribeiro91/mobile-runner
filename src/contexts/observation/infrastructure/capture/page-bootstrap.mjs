import { OBSERVE_REPORT_PATH, AGENT_SCRIPT_PATH, AGENT_BELL_PATH } from '../../../device-route/domain/observed-page.mjs';
import { reduxHookScript } from '../inspector/redux-hook.mjs';
import { bridgeStepsScript, stepsScript } from './page-steps.mjs';
import { formatConsole } from '../logs/console-format.mjs';

/**
 * What the Runner's route adds to the HTML it serves to a device, so the app's console, errors and requests to other hosts reach the session logs
 * without any setting on the device. It reports in the same event shape as the DevTools collector. Requests to the page's own origin are not reported
 * here: they pass through the route, which records them itself.
 */
const scriptFor = beaconUrl => `(function () {
  if (window.__runnerObserve) return;
  window.__runnerObserve = 1;
${beaconUrl ? '' : `  // The inspector's agent loads only when the Runner rings this bell; with nobody inspecting, the cost is one idle connection. Only the app's own page answers: a frame inside it would take the inspector's link away from it.
  if (window.EventSource && document.head && window.top === window) {
    var bell = new EventSource('${AGENT_BELL_PATH}');
    bell.onmessage = function (event) {
      if (event.data !== 'load') return;
      if (window.__runnerAgent) { window.__runnerAgent.connect(); return; }
      var tag = document.createElement('script'); tag.src = '${AGENT_SCRIPT_PATH}'; document.head.appendChild(tag);
    };
  }
`}  var queue = [], timer = null, sending = false, dropped = 0, post = window.fetch ? window.fetch.bind(window) : null;
  function later(ms) { if (!timer) timer = setTimeout(flush, ms); }
  function flush() {
    timer = null;
    if (!queue.length || !post || sending) return;
    if (dropped) { queue.unshift({ kind: 'console', level: 'warn', text: dropped + ' eventos não registrados' }); dropped = 0; }
    var batch = queue.splice(0, 100), now = Date.now();
    // The phone's clock is not the computer's: a step says how long ago it was.
    batch.forEach(function (event) { if (event.t) event.age = now - event.t; });
    var body = JSON.stringify({ events: batch });
    sending = true;
    // A failed delivery (the Runner is closed, the network blinked) is retried with the same events; the app never notices. keepalive refuses bodies over 64 KiB, so only small ones ask for it.
    var failed = function () { queue.unshift.apply(queue, batch); sending = false; later(3000); };
    try {
${beaconUrl ? `      post('${beaconUrl}', { method: 'POST', mode: 'no-cors', keepalive: body.length < 20000, headers: { 'content-type': 'text/plain' }, body: body })` : `      post('${OBSERVE_REPORT_PATH}', { method: 'POST', keepalive: body.length < 20000, headers: { 'content-type': 'application/json' }, body: body })`}
        .then(function () { sending = false; if (queue.length) later(300); }, failed);
    } catch (e) { failed(); }
  }
  function push(event) { if (event.kind === 'step') event.t = Date.now(); if (queue.length >= 5000) { dropped++; return; } queue.push(event); later(300); }
  function show(value) {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return String(value.stack || value);
    try { var json = JSON.stringify(value); return json === undefined ? String(value) : json; } catch (e) { return String(value); }
  }
  ${formatConsole}
  var groups = { group: 'start', groupCollapsed: 'collapsed', groupEnd: 'end' };
  ['log', 'info', 'debug', 'warn', 'error', 'group', 'groupCollapsed', 'groupEnd'].forEach(function (name) {
    var original = console[name], group = groups[name];
    if (typeof original !== 'function') return;
    console[name] = function () {
      try { push({ kind: 'console', level: group ? 'log' : name, group: group, text: formatConsole([].slice.call(arguments), show).text }); } catch (e) {}
      // A log never breaks the app: WebKit's own console throws RangeError building the preview of a deep object while an inspector is attached.
      try { return original.apply(this, arguments); } catch (e) { try { push({ kind: 'console', level: 'warn', text: 'O console do aparelho não conseguiu exibir a mensagem anterior: ' + e }); } catch (ignored) {} }
    };
  });
  window.addEventListener('error', function (event) {
    if (event.message) push({ kind: 'exception', text: event.message, url: event.filename, line: event.lineno });
  });
  window.addEventListener('unhandledrejection', function (event) { push({ kind: 'exception', text: 'Promise rejeitada: ' + show(event.reason) }); });
  function foreign(url) { try { var origin = new URL(url, location.href).origin; return origin !== location.origin${beaconUrl ? ` && origin !== new URL('${beaconUrl}').origin` : ''}; } catch (e) { return false; } }
  var readable = /text|json|xml|javascript|x-www-form/;
  // A native bridge (Capacitor and the like) replaces fetch and XMLHttpRequest after this script ran: whatever is assigned later is wrapped too, so the calls it sends are still seen.
  function intercept(name, wrap) {
    if (!window[name]) return;
    var current = wrap(window[name]);
    try { Object.defineProperty(window, name, { configurable: true, enumerable: true, get: function () { return current; }, set: function (value) { current = typeof value === 'function' ? wrap(value) : value; } }); } catch (e) { window[name] = current; }
  }
  function wrapFetch(originalFetch) {
    if (originalFetch.__runner) return originalFetch;
    var wrapped = function (input, init) {
      var request;
      try { request = new Request(input, init); } catch (e) { return originalFetch.apply(this, arguments); }
      if (!foreign(request.url)) return originalFetch.apply(this, arguments);
      var started = Date.now(), headers = {};
      request.headers.forEach(function (value, key) { headers[key] = value; });
      var base = { kind: 'http', method: request.method, url: request.url, requestHeaders: headers };
      if (init && typeof init.body === 'string') base.requestBody = { body: init.body };
      return originalFetch.apply(this, arguments).then(function (response) {
        var type = response.headers.get('content-type') || '', responseHeaders = {};
        response.headers.forEach(function (value, key) { responseHeaders[key] = value; });
        base.status = response.status; base.durationMs = Date.now() - started; base.responseHeaders = responseHeaders; base.mimeType = type.split(';')[0];
        if (readable.test(type)) response.clone().text().then(function (body) { base.responseBody = { body: body }; push(base); }, function () { push(base); });
        else push(base);
        return response;
      }, function (error) {
        base.failed = true; base.errorText = String(error && error.message || error); base.durationMs = Date.now() - started; push(base);
        throw error;
      });
    };
    wrapped.__runner = true;
    return wrapped;
  }
  intercept('fetch', wrapFetch);
  function instrument(xhr) {
    var open = xhr.open, send = xhr.send;
    try {
      xhr.open = function (method, url) { try { this.__runner = { method: String(method).toUpperCase(), url: new URL(url, location.href).href }; } catch (e) {} return open.apply(this, arguments); };
      xhr.send = function (body) {
        var meta = this.__runner, self = this;
        if (meta && foreign(meta.url)) {
          var started = Date.now();
          if (typeof body === 'string') meta.requestBody = { body: body };
          self.addEventListener('loadend', function () {
            var responseHeaders = {};
            String(self.getAllResponseHeaders()).split(/\\r?\\n/).forEach(function (line) { var at = line.indexOf(':'); if (at > 0) responseHeaders[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim(); });
            var type = responseHeaders['content-type'] || '';
            var event = { kind: 'http', method: meta.method, url: meta.url, status: self.status || undefined, failed: self.status === 0, errorText: self.status === 0 ? 'sem resposta' : undefined,
              durationMs: Date.now() - started, responseHeaders: responseHeaders, mimeType: type.split(';')[0], requestBody: meta.requestBody };
            if (readable.test(type) && (self.responseType === '' || self.responseType === 'text')) event.responseBody = { body: self.responseText };
            push(event);
          });
        }
        return send.apply(this, arguments);
      };
    } catch (e) {}
    return xhr;
  }
  function wrapXhr(Constructor) {
    if (Constructor.__runner) return Constructor;
    var wrapped = function () { return instrument(new Constructor()); };
    wrapped.prototype = Constructor.prototype;
    Object.getOwnPropertyNames(Constructor).forEach(function (key) { if (!(key in wrapped)) { try { wrapped[key] = Constructor[key]; } catch (e) {} } });
    wrapped.__runner = true;
    return wrapped;
  }
  intercept('XMLHttpRequest', wrapXhr);
  function withParams(url, params) {
    try { if (params && Object.keys(params).length) { var query = new URLSearchParams(); Object.keys(params).forEach(function (key) { [].concat(params[key]).forEach(function (value) { query.append(key, value); }); }); return url + (url.indexOf('?') < 0 ? '?' : '&') + query; } } catch (e) {}
    return url;
  }
${bridgeStepsScript}  ${stepsScript('push(step);')}
  // A native bridge's own HTTP plugin (Capacitor's CapacitorHttp) is called directly by apps and never crosses fetch, XMLHttpRequest or the WebView's network: when the bridge is there, the plugin's calls are reported from the one door every plugin call goes through.
  function hookBridge(bridge) {
    if (!bridge || bridge.__runnerHooked) return;
    bridge.__runnerHooked = true;
    var nativePromise = bridge.nativePromise;
    function hookListeners() {
      var nativeCallback = bridge.nativeCallback;
      if (typeof nativeCallback !== 'function' || nativeCallback.__runner) return;
      var wrapped = function (plugin, method, options, callback) { var args = [].slice.call(arguments); args[3] = bridgeListener(plugin, method, options, callback); return nativeCallback.apply(this, args); };
      wrapped.__runner = true;
      try { bridge.nativeCallback = wrapped; } catch (e) {}
    }
    hookListeners();
    try {
      bridge.nativePromise = function (plugin, method, options) {
        var promise = nativePromise.apply(this, arguments);
        hookListeners();
        try { bridgeStep(plugin, method, options, promise); } catch (e) {}
        if (plugin !== 'CapacitorHttp' || !options || typeof options.url !== 'string') return promise;
        var started = Date.now(), url = options.url, base;
        url = withParams(url, options.params);
        base = { kind: 'http', method: String(options.method || (method === 'request' ? 'GET' : method)).toUpperCase(), url: url, requestHeaders: options.headers || {} };
        if (options.data !== undefined && options.data !== null) base.requestBody = { body: show(options.data) };
        return promise.then(function (answer) {
          var headers = answer && answer.headers || {}, type = String(headers['Content-Type'] || headers['content-type'] || '');
          base.status = answer && answer.status; base.durationMs = Date.now() - started; base.responseHeaders = headers; base.mimeType = type.split(';')[0];
          if (answer && answer.data !== undefined && (!type || readable.test(type))) base.responseBody = { body: show(answer.data) };
          push(base);
          return answer;
        }, function (error) { base.failed = true; base.errorText = String(error && error.message || error); base.durationMs = Date.now() - started; push(base); throw error; });
      };
    } catch (e) {}
  }
  // The bridge may be there already, or arrive (or get its door) later: hooked the instant it exists, so the app's first calls are not missed.
  function watchBridge(bridge) {
    if (!bridge) return;
    if (typeof bridge.nativePromise === 'function') { hookBridge(bridge); return; }
    var door;
    try { Object.defineProperty(bridge, 'nativePromise', { configurable: true, enumerable: true, get: function () { return door; }, set: function (value) { door = value; if (typeof value === 'function') hookBridge(bridge); } }); } catch (e) {}
  }
  // Cordova's native HTTP plugin (cordova-plugin-advanced-http, Ionic Native HTTP) runs the request in Java or Swift, outside the WebView's network:
  // every call (get, post, upload, download) goes through its one public door, cordova.plugin.http.sendRequest, reported here with what came back.
  function hookCordovaHttp() {
    var http = window.cordova && window.cordova.plugin && window.cordova.plugin.http;
    if (!http || typeof http.sendRequest !== 'function' || http.sendRequest.__runner) return;
    var send = http.sendRequest;
    var wrapped = function (url, options, success, failure) {
      if (typeof success !== 'function' || typeof failure !== 'function') return send.apply(this, arguments);
      var opts = options || {}, started = Date.now();
      var base = { kind: 'http', method: String(opts.method || 'get').toUpperCase(), url: withParams(String(url), opts.params), requestHeaders: opts.headers || {} };
      if (opts.data !== undefined && opts.data !== null) base.requestBody = { body: show(opts.data) };
      var report = function (answer, failed) {
        try {
          var headers = answer && answer.headers || {}, type = String(headers['content-type'] || headers['Content-Type'] || ''), data = answer && (failed ? answer.error : answer.data);
          base.durationMs = Date.now() - started; base.responseHeaders = headers; base.mimeType = type.split(';')[0];
          if (answer && answer.status > 0) base.status = answer.status;
          else { base.failed = true; base.errorText = String(answer && answer.error || 'sem resposta'); }
          if (data !== undefined && data !== null && (!type || readable.test(type))) base.responseBody = { body: show(data) };
          push(base);
        } catch (e) {}
      };
      return send.call(this, url, options, function (answer) { report(answer, false); return success.apply(this, arguments); }, function (answer) { report(answer, true); return failure.apply(this, arguments); });
    };
    wrapped.__runner = true;
    http.sendRequest = wrapped;
  }
  hookCordovaHttp();
  try { document.addEventListener('deviceready', hookCordovaHttp, false); } catch (e) {}
  // Where the page is, for the app's address bar: a route change inside the document never crosses the network, and not every protocol announces it (the iPhone's does not).
  function where() { try { push({ kind: 'location', url: location.href, secure: window.isSecureContext !== false }); } catch (e) {} }
  try {
    ['pushState', 'replaceState'].forEach(function (name) {
      var original = history[name];
      if (typeof original === 'function') history[name] = function () { var result = original.apply(this, arguments); where(); return result; };
    });
    window.addEventListener('popstate', where); window.addEventListener('hashchange', where);
    where();
  } catch (e) {}
  if (window.Capacitor) watchBridge(window.Capacitor);
  else { var held; try { Object.defineProperty(window, 'Capacitor', { configurable: true, enumerable: true, get: function () { return held; }, set: function (value) { held = value; watchBridge(value); } }); } catch (e) {} }
})();
`;

export const observeScript = scriptFor();

/** What the route serves as the first script of the page: the store hook must exist before the app creates its store, and no later command can put it there. */
export const routeObserveScript = `${reduxHookScript};\n${observeScript}`;

/** The same observer baked into a packaged app: it reports to the Runner at `beaconUrl` and does nothing, silently, when that address does not answer. */
export const beaconScript = beaconUrl => scriptFor(beaconUrl);
