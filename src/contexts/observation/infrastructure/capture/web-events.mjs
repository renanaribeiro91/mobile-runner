const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
const CONSOLE_LEVELS = { log: 'info', info: 'info', debug: 'debug', trace: 'debug', warning: 'warn', warn: 'warn', error: 'error', assert: 'error', verbose: 'debug' };
const text = value => typeof value === 'string' ? value : '';
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** Where the line came from and the structured values, as the page reported them. */
const SERVICE_WORKER = /(?:^|[\/.-])(?:ngsw(?:-worker)?|service-?worker|sw|workbox[\w.-]*)\.js$|^\s*\[?(?:service ?worker|ngsw|sw)\b/i;
const detailOf = event => {
  const detail = { ...(event.kind !== 'http' && (SERVICE_WORKER.test(String(event.url ?? '').split(/[?#]/)[0]) || SERVICE_WORKER.test(text(event.text))) ? { serviceWorker: true } : {}), ...(Array.isArray(event.args) && event.args.length ? { args: event.args } : {}), ...(Array.isArray(event.stack) && event.stack.length ? { stack: event.stack } : {}),
    ...(typeof event.url === 'string' && event.url ? { url: event.url } : {}), ...(Number.isInteger(event.line) ? { line: event.line } : {}) };
  return Object.keys(detail).length ? { detail } : {};
};

/** Address without credentials, query or fragment: what identifies a request in a summary. */
export function cleanUrl(raw) {
  try {
    const url = new URL(raw);
    return ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) ? `${url.protocol}//${url.host}${url.pathname}` : null;
  } catch { return null; }
}

/** Path and query as the app sent them, like the DevTools Network list. */
const requestPath = raw => { const url = new URL(raw); return `${url.pathname}${url.search}`; };

/**
 * One event seen in the Runner's browser window as a session log line. The window sends raw facts; this decides what
 * is shown: console text as it came, and for requests method, path with query, status and duration.
 * Headers, cookies and bodies live in the request record.
 */
const NATIVE_LEVELS = { trace: 'trace', debug: 'debug', info: 'info', warn: 'warn', error: 'error', fatal: 'fatal' };
export function observedLog(event) {
  if (!event || typeof event !== 'object') return null;
  if (event.kind === 'console' || event.kind === 'log') {
    const message = text(event.text) || (event.group && event.group !== 'end' ? 'Grupo' : '');
    return message ? { channel: 'console', severity: CONSOLE_LEVELS[event.level] ?? 'info', message, ...detailOf(event) } : null;
  }
  if (event.kind === 'native') {
    const message = text(event.text);
    return message && (event.platform === 'android' || event.platform === 'ios') ? { channel: event.platform, severity: CONSOLE_LEVELS[event.level] ?? NATIVE_LEVELS[event.level] ?? 'info', message, ...(typeof event.ts === 'string' && !Number.isNaN(Date.parse(event.ts)) ? { ts: event.ts } : {}) } : null;
  }
  if (event.kind === 'exception') {
    const message = text(event.text);
    return message ? { channel: 'console', severity: 'error', message, ...detailOf(event) } : null;
  }
  if (event.kind === 'http') {
    const address = cleanUrl(event.url);
    // The Runner's own doors on the route (observe, agent) are not the app's traffic.
    if (!address || new URL(address).pathname.startsWith('/__runner/')) return null;
    const method = METHODS.has(event.method) ? event.method : 'OTHER';
    const status = finite(event.status), duration = finite(event.durationMs);
    const failed = event.failed === true;
    const outcome = failed ? 'falhou' : status === undefined ? 'sem resposta' : String(status);
    // The line is a summary: method, status, path with query and time. The full address, headers and bodies live in the request record.
    const size = finite(event.size) ?? bodyBuffer(event.responseBody)?.length;
    return { channel: 'http', severity: failed || (status ?? 0) >= 500 ? 'error' : (status ?? 0) >= 400 ? 'warn' : 'info',
      message: `${method} ${outcome} ${requestPath(event.url)}${duration === undefined ? '' : ` · ${Math.round(duration)} ms`}${event.viaServiceWorker ? ' · via service worker' : ''}`,
      detail: { method, host: new URL(event.url).host, ...(event.viaServiceWorker ? { viaServiceWorker: true } : {}), ...(status === undefined ? {} : { status }), ...(failed ? { failed } : {}), ...(size ? { size } : {}) } };
  }
  if (event.kind === 'navigation') {
    const address = cleanUrl(event.url);
    return address ? { channel: 'runner', severity: 'info', code: 'APP_NAVIGATED', message: `O app abriu ${address.replace(/^\w+:\/\//, '')}`, detail: { url: address } } : null;
  }
  return null;
}

/** What the request record keeps of an http event, as the app sent and received it (nothing masked). */
export function requestRecord(event) {
  const headers = value => value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [String(key), String(item)])) : {};
  return { method: METHODS.has(event.method) ? event.method : 'OTHER', url: String(event.url), status: finite(event.status), durationMs: finite(event.durationMs),
    failed: event.failed === true, errorText: typeof event.errorText === 'string' ? event.errorText : undefined,
    requestHeaders: headers(event.requestHeaders), responseHeaders: headers(event.responseHeaders), mimeType: typeof event.mimeType === 'string' ? event.mimeType : undefined,
    bodiesNotStored: typeof event.bodiesNotStored === 'string' ? event.bodiesNotStored : undefined, ...(Array.isArray(event.initiator) && event.initiator.length ? { initiator: event.initiator.slice(0, 20).map(frame => ({ function: text(frame.function), url: text(frame.url), line: finite(frame.line), column: finite(frame.column) })) } : {}), ...(event.viaServiceWorker === true ? { viaServiceWorker: true } : {}) };
}

/** A body as the window sent it: text, or base64 for what is not text. */
export function bodyBuffer(body) {
  if (!body || typeof body.body !== 'string' || !body.body) return undefined;
  return Buffer.from(body.body, body.base64Encoded ? 'base64' : 'utf8');
}
