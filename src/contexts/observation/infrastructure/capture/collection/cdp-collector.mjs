// One collector for every place the app runs: the Runner's browser window (Electron debugger), the Android WebView
// (DevTools socket) and the iOS WebView (Web Inspector). Each transport hands over protocol messages by name; the
// collector turns them into the same events (console, exceptions, complete requests) and delivers them in batches,
// off the page's path. Requests leave complete (address, every header, both bodies) by the owner's decision.
import { formatConsole } from '../../logs/console/console-format.mjs';
import { STEP_BINDING } from '../page/page-steps.mjs';
import { OBSERVE_SCRIPT_PATH } from '../../../../device-route/domain/observed-page.mjs';
const FLUSH_MS = 500;
const MAX_BATCH = 200;
const MAX_QUEUE = MAX_BATCH * 5;
// Streams are not stored: their body never ends while the page is open.
const STREAM_TYPES = new Set(['Media', 'WebSocket', 'EventSource']);
// An object logged to the console reads like DevTools shows it, from the preview the protocol already sends.
const previewText = preview => {
  const items = (preview.properties ?? []).map(item => preview.subtype === 'array' ? propertyText(item) : `${item.name}: ${propertyText(item)}`);
  if (preview.overflow) items.push('…');
  return preview.subtype === 'array' ? `[${items.join(', ')}]` : `{${items.length ? ` ${items.join(', ')} ` : ''}}`;
};
const propertyText = item => item.valuePreview ? previewText(item.valuePreview) : item.type === 'string' ? JSON.stringify(item.value ?? '') : String(item.value ?? item.type);
// Errors, dates and functions read best as their description; plain objects and arrays as their contents.
const argumentText = argument => argument?.value !== undefined ? String(argument.value)
  : argument?.preview && [undefined, 'array'].includes(argument.subtype) ? previewText(argument.preview)
  : argument?.description ?? argument?.type ?? '';
// Console objects are read whole at the page as nodes: plain values, { $: text }, { $o, p } for objects and { $a, n, p } for arrays; a cut says so.
const MAX_DEPTH = 8;
const MAX_BYTES = 32 * 1024;
const MAX_ARGS = 6;
const RESOLVE_TIMEOUT_MS = 2000;
const INLINE_CHARS = 80;
const SERIALIZER = `function (maxDepth, maxBytes) {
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
const plainKey = key => /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
/** The DevTools-like text of a node: short structures on one line, long ones indented. */
const nodeText = (node, indent = '') => {
  if (node === null || typeof node !== 'object') return typeof node === 'string' ? JSON.stringify(node) : String(node);
  if ('$' in node) return node.$;
  const inner = `${indent}  `;
  const array = '$a' in node;
  const parts = node.p.map(item => array ? nodeText(item, inner) : `${plainKey(item[0])}: ${nodeText(item[1], inner)}`);
  const head = array ? (node.$a === 'Array' ? '' : `${node.$a}(${node.n}) `) : node.$o ? `${node.$o} ` : '';
  const [open, close] = array ? ['[', ']'] : ['{', '}'];
  if (!parts.length) return `${head}${open}${close}`;
  const flat = parts.join(', ');
  return flat.length <= INLINE_CHARS && !flat.includes('\n') ? `${head}${open} ${flat} ${close}` : `${head}${open}\n${parts.map(part => `${inner}${part}`).join(',\n')}\n${indent}${close}`;
};
const showNode = node => typeof node === 'string' ? node : nodeText(node);
const argsText = nodes => nodes.map(showNode).join(' ');
const GROUPS = { startGroup: 'start', startGroupCollapsed: 'collapsed', endGroup: 'end' };
// The Runner's own console wrapper is never where the app logged: its frame is left out so the stack starts at the app's code.
const framesOf = (trace, lineBase = 0) => (trace?.callFrames ?? []).filter(frame => !String(frame.url ?? '').endsWith(OBSERVE_SCRIPT_PATH)).map(frame => ({ function: frame.functionName ?? '', url: frame.url ?? '', line: frame.lineNumber + lineBase, column: frame.columnNumber + lineBase }));
const originOf = (url, line) => url ? ` (${url}${line ? `:${line}` : ''})` : '';
const noBody = status => [204, 304].includes(status) || (status >= 300 && status < 400);

/**
 * @param {{ command(method: string, params?: object): Promise<any>, emit(events: object[]): void, flushMs?: number }} options
 * `command` sends a protocol command and resolves with its result (or rejects); `emit` receives each batch.
 */
export function createCollector({ command, emit, flushMs = FLUSH_MS, now = () => performance.now() }) {
  const queue = [];
  let closed = false;
  const requests = new Map();
  // WebKit's stopwatch stands still without a timeline, so a stamp difference that is not positive is not a measurement: arrival time is used.
  const lasted = (request, stamp) => {
    const reported = (stamp - request.started) * 1000, arrived = now() - request.arrivedAt;
    return reported > 0 ? reported : arrived > 0 ? arrived : undefined;
  };
  const ask = (method, params) => command(method, params).catch(() => undefined);
  // The timer exists only while events wait: a quiet page wakes nothing.
  let timer;
  const flush = () => { clearTimeout(timer); timer = undefined; for (const event of queue) event.age = Date.now() - event.t; while (queue.length) emit(queue.splice(0, MAX_BATCH)); };
  const push = event => {
    if (!event || closed || queue.length >= MAX_QUEUE) return;
    event.t ??= Date.now();
    queue.push(event);
    if (!timer) { timer = setTimeout(flush, flushMs); timer.unref?.(); }
  };
  let chain = Promise.resolve();
  let waiting = 0;
  // Resolving an object takes a round trip: every event waits in line so they leave in the order the page produced them.
  const ordered = work => { if (waiting >= MAX_QUEUE) return; waiting++; chain = chain.then(work).catch(() => {}).finally(() => { waiting--; }); };
  const within = async promise => {
    let timer;
    try { return await Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, RESOLVE_TIMEOUT_MS); timer.unref?.(); })]); }
    finally { clearTimeout(timer); }
  };
  async function resolveArgument(argument, resolved = true) {
    if (!argument || typeof argument !== 'object') return argument ?? { $: 'undefined' };
    if (argument.objectId === undefined) {
      if (argument.unserializableValue) return { $: argument.unserializableValue };
      if (argument.value !== undefined) return argument.value;
      return { $: argument.type === 'undefined' ? 'undefined' : argumentText(argument) };
    }
    let node;
    if (resolved) {
      const result = await within(ask('Runtime.callFunctionOn', { objectId: argument.objectId, functionDeclaration: SERIALIZER, arguments: [{ value: MAX_DEPTH }, { value: MAX_BYTES }], returnByValue: true }));
      if (result && !result.exceptionDetails && !result.wasThrown && result.result?.value !== undefined) node = result.result.value;
    }
    void ask('Runtime.releaseObject', { objectId: argument.objectId });
    return node ?? { $: argumentText(argument) };
  }
  const resolveAll = arguments_ => Promise.all(arguments_.map((argument, at) => resolveArgument(argument, at < MAX_ARGS)));
  async function consoleEvent(level, arguments_, text, frames, origin, type) {
    const group = GROUPS[type];
    if (group === 'end') return { kind: 'console', level: 'log', group, text: '' };
    const { items: args, text: joined } = arguments_.length ? formatConsole(await resolveAll(arguments_), showNode) : { items: [], text: text ?? '' };
    const url = origin?.url ?? frames[0]?.url, line = origin?.line ?? frames[0]?.line;
    const structured = args.some(node => node !== null && typeof node === 'object' && !('$' in node));
    return { kind: 'console', level: group ? 'log' : level, ...(group ? { group } : {}), text: joined || (level === 'error' ? `Erro sem mensagem${originOf(url, line)}` : ''), ...(structured ? { args } : {}),
      ...(frames.length ? { stack: frames } : {}), ...(url ? { url } : {}), ...(line ? { line } : {}) };
  }
  async function exceptionEvent(details = {}) {
    const thrown = details.exception;
    const frames = framesOf(details.stackTrace, 1);
    const url = details.url || frames[0]?.url, line = details.lineNumber === undefined ? frames[0]?.line : details.lineNumber + 1;
    let text, args;
    if (thrown?.description && (thrown.subtype === 'error' || thrown.objectId === undefined)) text = thrown.description.split('\n')[0];
    else if (thrown) {
      const node = await resolveArgument(thrown);
      const body = argsText([node]);
      if (body) { text = `${details.text ?? 'Uncaught'} ${body}`; if (node !== null && typeof node === 'object' && !('$' in node)) args = [node]; }
    }
    return { kind: 'exception', text: text || details.text || `Erro sem mensagem${originOf(url, line)}`, ...(args ? { args } : {}), ...(frames.length ? { stack: frames } : {}), ...(url ? { url } : {}), ...(line ? { line } : {}) };
  }

  function finish(requestId, failed, params) {
    const request = requests.get(requestId);
    requests.delete(requestId);
    if (!request || params.canceled) return;
    const event = { kind: 'http', method: request.method, url: request.url, status: request.status, failed, errorText: failed ? params.errorText : undefined,
      durationMs: lasted(request, params.timestamp), ...(request.initiator?.length ? { initiator: request.initiator } : {}), requestHeaders: request.requestHeaders, responseHeaders: request.responseHeaders, mimeType: request.mimeType, ...(request.viaServiceWorker ? { viaServiceWorker: true } : {}),
      ...(params.encodedDataLength > 0 ? { size: params.encodedDataLength } : {}) };
    if (STREAM_TYPES.has(request.type)) { event.bodiesNotStored = request.type; ordered(async () => push(event)); return; }
    ordered(async () => {
      if (request.postData !== undefined) event.requestBody = { body: request.postData, base64Encoded: false };
      else if (request.hasPostData) { const posted = await ask('Network.getRequestPostData', { requestId }); if (posted?.postData) event.requestBody = { body: posted.postData, base64Encoded: false }; }
      if (!failed && !noBody(request.status)) {
        const response = await ask('Network.getResponseBody', { requestId });
        if (response) event.responseBody = { body: response.body, base64Encoded: response.base64Encoded };
      }
      push(event);
    });
  }

  function onMessage(method, params = {}) {
    if (method === 'Runtime.consoleAPICalled') ordered(async () => push(await consoleEvent(params.type, params.args ?? [], '', framesOf(params.stackTrace, 1), undefined, params.type)));
    // WebKit reports the console through one domain: the objects come as parameters and lines already count from 1.
    else if (method === 'Console.messageAdded') {
      const message = params.message ?? {};
      ordered(async () => push(await consoleEvent(message.level, message.parameters ?? [], message.text, framesOf(message.stackTrace), { url: message.url, line: message.line }, message.type)));
    }
    else if (method === 'Runtime.exceptionThrown') ordered(async () => push(await exceptionEvent(params.exceptionDetails)));
    // Where the page is now, for the address bar: a full navigation (main frame) or a route change inside the document. Never a log line.
    else if (method === 'Page.frameNavigated') { if (!params.frame?.parentId) ordered(async () => push({ kind: 'location', url: params.frame?.url })); }
    else if (method === 'Page.navigatedWithinDocument') ordered(async () => push({ kind: 'location', url: params.url }));
    // What the person did, told by the page's own listener: only what the listener writes is read, never the page's words as commands.
    else if (method === 'Runtime.bindingCalled') { if (params.name === STEP_BINDING) { try { const step = JSON.parse(params.payload); if (step?.kind === 'step') { step.t = Date.now(); ordered(async () => push(step)); } } catch { /* not a step */ } } }
    else if (method === 'Log.entryAdded') ordered(async () => push({ kind: 'log', level: params.entry?.level, text: params.entry?.text }));
    else if (method === 'Network.requestWillBeSent') {
      if (params.redirectResponse && requests.has(params.requestId)) {
        const previous = requests.get(params.requestId);
        requests.delete(params.requestId);
        const redirect = { kind: 'http', method: previous.method, url: previous.url, status: params.redirectResponse.status, durationMs: lasted(previous, params.timestamp),
          requestHeaders: previous.requestHeaders, responseHeaders: params.redirectResponse.headers };
        ordered(async () => push(redirect));
      }
      if (params.type === 'Document' && !params.redirectResponse) ordered(async () => push({ kind: 'navigation', url: params.request?.url }));
      requests.set(params.requestId, { method: params.request?.method, url: params.request?.url, started: params.timestamp, arrivedAt: now(), type: params.type,
        requestHeaders: { ...params.request?.headers }, postData: params.request?.postData, hasPostData: params.request?.hasPostData,
        initiator: params.initiator?.stack ? framesOf(params.initiator.stack, 1) : framesOf({ callFrames: params.initiator?.stackTrace }) });
    } else if (method === 'Network.requestWillBeSentExtraInfo') { const request = requests.get(params.requestId); if (request) Object.assign(request.requestHeaders, params.headers); }
    else if (method === 'Network.responseReceived') {
      const request = requests.get(params.requestId);
      if (request) Object.assign(request, { ...(params.response?.fromServiceWorker ? { viaServiceWorker: true } : {}), status: params.response?.status, mimeType: params.response?.mimeType, responseHeaders: { ...params.response?.headers } });
    } else if (method === 'Network.responseReceivedExtraInfo') { const request = requests.get(params.requestId); if (request) Object.assign(request.responseHeaders ??= {}, params.headers); }
    else if (method === 'Network.loadingFinished') finish(params.requestId, false, params);
    else if (method === 'Network.loadingFailed') finish(params.requestId, true, params);
  }

  /** The commands every transport sends once connected. */
  const enable = webkit => Promise.all((webkit ? ['Console.enable', 'Network.enable'] : ['Network.enable', 'Runtime.enable', 'Log.enable', 'Page.enable']).map(name => ask(name).catch(error => { if (name !== 'Page.enable') throw error; })));
  return { onMessage, enable, flush, close() { if (closed) return; flush(); closed = true; requests.clear(); } };
}
