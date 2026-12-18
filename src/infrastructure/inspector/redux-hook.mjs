// @ts-check
/**
 * The page side of the store panel: a `__REDUX_DEVTOOLS_EXTENSION__` that records instead of showing. Any store that already talks to Redux DevTools
 * (NgRx included) connects to it with no change in the app. It keeps references to the last states and only serializes what the Runner asks for, so a
 * page whose store does not use the protocol pays nothing and one that does pays a list of references. Read-only: it never dispatches into the app.
 */
export const reduxHookScript = `(function () {
  if (window.__REDUX_DEVTOOLS_EXTENSION__) return;
  var MAX = 200, log = [], seq = 0, count = 0, instances = {};
  function record(id, type, action, state) { log.push({ n: ++seq, id: id, t: Date.now(), type: type, action: action, state: state }); if (log.length > MAX) log.shift(); }
  function show(value, depth, seen) {
    if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.length > 2000 ? value.slice(0, 2000) + '…' : value;
    if (typeof value === 'undefined') return '[undefined]';
    if (typeof value === 'function') return '[Function]';
    if (typeof value === 'bigint' || typeof value === 'symbol') return String(value);
    if (seen.indexOf(value) >= 0) return '[Circular]';
    if (depth > 8) return '[…]';
    seen = seen.concat([value]);
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) { var list = value.slice(0, 200).map(function (item) { return show(item, depth + 1, seen); }); if (value.length > 200) list.push('[+' + (value.length - 200) + ']'); return list; }
    var out = {}, keys = Object.keys(value);
    keys.slice(0, 200).forEach(function (key) { try { out[key] = show(value[key], depth + 1, seen); } catch (e) { out[key] = '[erro]'; } });
    if (keys.length > 200) out['[+]'] = keys.length - 200;
    return out;
  }
  function connect(options) {
    var id = (options && options.instanceId) || 'i' + (++count);
    instances[id] = { name: (options && options.name) || id };
    return {
      init: function (state) { record(id, 'INIT', null, state); },
      // NgRx sends its lifted action ({ type: 'PERFORM_ACTION', action }); the Redux DevTools extension shows the action inside, and so does the Store tab.
      send: function (action, state) { record(id, 'ACTION', action && action.type === 'PERFORM_ACTION' && action.action ? action.action : action, state); },
      subscribe: function () { return function () {}; }, unsubscribe: function () {}, error: function () {},
    };
  }
  function enhancer(config) {
    return function (createStore) { return function (reducer, preloaded, enhance) {
      var store = createStore(reducer, preloaded, enhance), link = connect(config), dispatch = store.dispatch;
      link.init(store.getState());
      store.dispatch = function (action) { var result = dispatch(action); link.send(action, store.getState()); return result; };
      return store;
    }; };
  }
  function extension(config) { return enhancer(config); }
  extension.connect = connect; extension.disconnect = function () {}; extension.send = function () {}; extension.listen = function () {}; extension.open = function () {}; extension.notifyErrors = function () {};
  window.__REDUX_DEVTOOLS_EXTENSION__ = extension;
  window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__ = function () {
    var fns = [].slice.call(arguments);
    if (fns.length === 1 && typeof fns[0] === 'object') return function () { var rest = [].slice.call(arguments); return compose([enhancer(fns[0])].concat(rest)); };
    return compose([enhancer()].concat(fns));
  };
  function compose(fns) { return fns.length ? fns.reduce(function (a, b) { return function () { return a(b.apply(this, arguments)); }; }) : function (x) { return x; }; }
  // NgRx without the app turning Redux DevTools on: the @ngrx/store classes are found among the modules webpack loaded (the one that exports '@ngrx/store/init'), and their own
  // State.next (the state after each action) and ScannedActionsSubject.next (the action that produced it) are observed. Nothing is dispatched. One scan per 5 s, only when the panel asks.
  // shortcut: needs a webpack build (Angular CLI with webpack, as Ionic/Angular apps use); a build without a webpack module registry has no store to find here, and the Redux DevTools path above still works.
  var found = [], scannedAt = 0, latestState;
  function adopt(exports) {
    var State = exports.State, Scanned = exports.ScannedActionsSubject;
    if (!State || !Scanned || !State.prototype || !Scanned.prototype || found.indexOf(State) >= 0) return;
    found.push(State);
    var id = 'ngrx' + found.length, stateNext = State.prototype.next, scannedNext = Scanned.prototype.next;
    instances[id] = { name: 'NgRx' };
    State.prototype.next = function (value) { latestState = value; return stateNext.apply(this, arguments); };
    Scanned.prototype.next = function (action) {
      try { if (action && action.type === exports.INIT) record(id, 'INIT', null, latestState); else record(id, 'ACTION', action, latestState); } catch (e) {}
      return scannedNext.apply(this, arguments);
    };
  }
  function scan() {
    var now = Date.now();
    if (now - scannedAt < 5000) return;
    scannedAt = now;
    Object.keys(window).forEach(function (key) {
      var chunks = window[key], require;
      if (!/^webpackChunk/.test(key) || !Array.isArray(chunks)) return;
      try { chunks.push([[Symbol('runner')], {}, function (r) { require = r; }]); } catch (e) { return; }
      var cache = require && require.c;
      if (!cache) return;
      Object.keys(cache).forEach(function (id) { try { var exports = cache[id] && cache[id].exports; if (exports && exports.INIT === '@ngrx/store/init') adopt(exports); } catch (e) {} });
    });
  }
  setTimeout(scan, 2000);
  window.__runnerStore = {
    info: function () { scan(); return { seen: seq > 0, instances: instances, last: seq }; },
    actions: function (since) { return log.filter(function (entry) { return entry.n > since; }).map(function (entry) { return { n: entry.n, id: entry.id, t: entry.t, type: entry.type, action: show(entry.action, 0, []) }; }); },
    state: function (n) { var found = log.filter(function (entry) { return entry.n === n; })[0]; return found ? show(found.state, 0, []) : undefined; },
  };
})();`;
