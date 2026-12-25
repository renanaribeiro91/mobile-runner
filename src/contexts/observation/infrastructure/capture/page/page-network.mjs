/** Hands every request the page makes to another origin (fetch and XMLHttpRequest) to `push`; defines `readable`, the content types kept as text. */
export const networkScript = beaconUrl => `  function foreign(url) { try { var origin = new URL(url, location.href).origin; return origin !== location.origin${beaconUrl ? ` && origin !== new URL('${beaconUrl}').origin` : ''}; } catch (e) { return false; } }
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
`;
