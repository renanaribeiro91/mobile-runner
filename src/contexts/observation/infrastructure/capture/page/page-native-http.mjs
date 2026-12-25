/** Defines `withParams(url, params)`: a native plugin takes the query apart from the address. */
export const paramsScript = `  function withParams(url, params) {
    try { if (params && Object.keys(params).length) { var query = new URLSearchParams(); Object.keys(params).forEach(function (key) { [].concat(params[key]).forEach(function (value) { query.append(key, value); }); }); return url + (url.indexOf('?') < 0 ? '?' : '&') + query; } } catch (e) {}
    return url;
  }
`;

/** Hands the requests of the native HTTP plugins of Capacitor and Cordova to `push`; defines `watchBridge(bridge)`. */
export const nativeHttpScript = `  // A native bridge's own HTTP plugin (Capacitor's CapacitorHttp) is called directly by apps and never crosses fetch, XMLHttpRequest or the WebView's network: when the bridge is there, the plugin's calls are reported from the one door every plugin call goes through.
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
`;

/** Watches Capacitor's bridge, there already or yet to come. */
export const watchBridgeScript = `  if (window.Capacitor) watchBridge(window.Capacitor);
  else { var held; try { Object.defineProperty(window, 'Capacitor', { configurable: true, enumerable: true, get: function () { return held; }, set: function (value) { held = value; watchBridge(value); } }); } catch (e) {} }
`;
