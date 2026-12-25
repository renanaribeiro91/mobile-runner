/** Runs in the page on one object (`this`) and answers it as the nodes `console-text` reads. */
export const SERIALIZER = `function (maxDepth, maxBytes) {
  var ancestors = [], bytes = 0, cut = { $: '… (limite de ' + Math.round(maxBytes / 1024) + ' KB)' };
  var atom = function (text) { return { $: text }; };
  var tag = function (value) { return Object.prototype.toString.call(value).slice(8, -1); };
  var keyOf = function (key) { return typeof key === 'string' ? key : (typeof key === 'object' && key) || typeof key === 'function' ? tag(key) : String(key); };
  var list = function (items, size, label, depth) {
    var nodes = [];
    for (var i = 0; i < items.length; i++) {
      if (bytes > maxBytes) { nodes.push(cut); break; }
      nodes.push(walk(items[i], depth + 1));
    }
    return { $a: label, n: size, p: nodes };
  };
  var walk = function (value, depth) {
    bytes += 12;
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      var room = maxBytes - bytes;
      bytes += value.length;
      return value.length > room ? value.slice(0, Math.max(room, 0)) + cut.$ : value;
    }
    if (typeof value === 'number') return isFinite(value) ? value : atom(String(value));
    if (typeof value === 'undefined') return atom('undefined');
    if (typeof value === 'bigint') return atom(value + 'n');
    if (typeof value === 'symbol') return atom(String(value));
    if (typeof value === 'function') return atom('ƒ ' + (value.name || '(anônima)') + '()');
    if (ancestors.indexOf(value) !== -1) return atom('[Circular]');
    if (depth >= maxDepth) return atom('… (limite de ' + maxDepth + ' níveis)');
    if (bytes > maxBytes) return cut;
    var kind = tag(value);
    if (kind === 'Date') return atom(isNaN(value) ? 'Invalid Date' : value.toISOString());
    if (kind === 'RegExp') return atom(String(value));
    if (kind === 'Error' || value instanceof Error) return atom(String(value.stack || value));
    if (typeof Node !== 'undefined' && value instanceof Node) {
      if (value.nodeType !== 1) return atom(value.nodeName);
      return atom('<' + value.localName + (value.id ? '#' + value.id : '') + (typeof value.className === 'string' && value.className.trim() ? '.' + value.className.trim().split(/\\s+/).join('.') : '') + '>');
    }
    if (/^(Promise|WeakMap|WeakSet|WeakRef|Window|Generator)$/.test(kind)) return atom('[' + kind + ']');
    ancestors.push(value);
    try {
      if (Array.isArray(value)) return list(value, value.length, 'Array', depth);
      if (ArrayBuffer.isView(value) && typeof value.length === 'number') return list(Array.prototype.slice.call(value, 0, 1000), value.length, value.constructor.name, depth);
      if (kind === 'Set') return list(Array.from(value), value.size, 'Set', depth);
      var pairs = [], keys = [];
      if (kind === 'Map') { value.forEach(function (item, key) { keys.push(keyOf(key)); pairs.push(item); }); }
      else keys = Object.keys(value);
      var nodes = [];
      for (var i = 0; i < keys.length; i++) {
        if (bytes > maxBytes) { nodes.push(['…', cut]); break; }
        bytes += keys[i].length;
        var descriptor = kind === 'Map' ? null : Object.getOwnPropertyDescriptor(value, keys[i]);
        nodes.push([keys[i], kind === 'Map' ? walk(pairs[i], depth + 1) : descriptor && descriptor.get && !('value' in descriptor) ? atom('(getter)') : walk(value[keys[i]], depth + 1)]);
      }
      var name = kind === 'Map' ? 'Map(' + value.size + ')' : value.constructor && value.constructor.name !== 'Object' ? value.constructor.name || '' : '';
      return { $o: name, p: nodes };
    } catch (error) {
      return atom('[não foi possível ler o objeto]');
    } finally { ancestors.pop(); }
  };
  return walk(this, 0);
}`;
