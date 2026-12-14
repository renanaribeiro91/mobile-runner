// @ts-check
import { requireCondition, RunnerError } from '../../domain/errors.mjs';
import { httpMetadata } from './events.mjs';

// Attach only to an explicitly selected local debugging target. No browser discovery, credentials,
// request bodies, headers, evaluation of page-supplied commands or remote debugging tunnels.
export class CdpObserver {
  constructor({ logger, knownHosts = {}, maxPending = 128, maxRequests = 512, timeoutMs = 5000 }) {
    this.logger = logger; this.maxPending = maxPending; this.maxRequests = maxRequests; this.timeoutMs = timeoutMs;
    this.pending = new Map(); this.requests = new Map(); this.exceptionCodes = new Set(); this.sequence = 0; this.channel = 'NOT_ATTACHED';
    this.knownHosts = knownHosts;
  }
  async attach(endpoint, WebSocketImpl = WebSocket) {
    const url = new URL(endpoint);
    requireCondition(url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password && !url.search, 'CDP_ENDPOINT_INVALID');
    requireCondition(!this.socket, 'CDP_ALREADY_ATTACHED');
    const socket = this.socket = new WebSocketImpl(url.href);
    socket.addEventListener('message', event => { void this.receive(event.data).catch(() => { this.channel = 'FAILED'; this.close(); }); });
    socket.addEventListener('close', () => this.disconnected());
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new RunnerError('CDP_TIMEOUT')), this.timeoutMs);
        socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
        socket.addEventListener('error', () => { clearTimeout(timer); reject(new RunnerError('CDP_ATTACH_FAILED')); }, { once: true });
      });
      for (const method of ['Network.enable', 'Runtime.enable', 'Page.enable']) await this.command(method);
      this.channel = 'ACTIVE'; return this.channel;
    } catch (error) { this.close(); throw error; }
  }
  command(method) {
    requireCondition(['Network.enable', 'Runtime.enable', 'Page.enable'].includes(method), 'CDP_COMMAND_DENIED');
    requireCondition(this.socket && this.pending.size < this.maxPending, 'CDP_BACKPRESSURE');
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new RunnerError('CDP_TIMEOUT')); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.send(JSON.stringify({ id, method })); }
      catch { clearTimeout(timer); this.pending.delete(id); reject(new RunnerError('CDP_DISCONNECTED')); }
    });
  }
  async receive(data) {
    requireCondition(typeof data === 'string' && data.length <= 1024 ** 2, 'CDP_MESSAGE_TOO_LARGE');
    const message = JSON.parse(data);
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (pending) { clearTimeout(pending.timer); this.pending.delete(message.id); message.error ? pending.reject(new RunnerError('CDP_COMMAND_FAILED')) : pending.resolve(); }
      return;
    }
    const p = message.params ?? {};
    if (message.method === 'Network.requestWillBeSent') {
      if (this.requests.size >= this.maxRequests) {
        this.requests.delete(this.requests.keys().next().value);
        await this.logger.emit({ source: 'http', level: 'WARN', eventCode: 'HTTP_EVENTS_DROPPED', count: 1 }); this.channel = 'OBSERVABILITY_DEGRADED';
      }
      // Retain only safe metadata, not request IDs/URLs/headers/bodies from the page.
      this.requests.set(p.requestId, { started: p.timestamp, operationId: `network-${++this.sequence}`, method: p.request?.method });
    } else if (message.method === 'Network.responseReceived') {
      const request = this.requests.get(p.requestId);
      if (request) {
        const metadata = httpMetadata({ ...request, url: p.response?.url, status: p.response?.status, durationMs: (p.timestamp - request.started) * 1000 }, this.knownHosts);
        await this.logger.emit({ ...metadata, level: 'INFO' });
      }
    } else if (message.method === 'Network.loadingFailed') {
      const request = this.requests.get(p.requestId);
      if (request) await this.logger.emit({ source: 'http', level: 'ERROR', operationId: request.operationId, eventCode: p.corsErrorStatus ? 'CORS_FAILURE' : 'HTTP_REQUEST_FAILED' });
      this.requests.delete(p.requestId);
    } else if (message.method === 'Network.loadingFinished') this.requests.delete(p.requestId);
    else if (['Runtime.exceptionThrown', 'Runtime.consoleAPICalled'].includes(message.method)) {
      const exception = message.method === 'Runtime.exceptionThrown';
      const text = exception ? String(p.exceptionDetails?.text ?? '') + ' ' + String(p.exceptionDetails?.exception?.description ?? '') : '';
      const safeCode = text.slice(0, 20000).match(/\b(?:NG|TS)\d{4,5}\b/)?.[0];
      if (exception && this.exceptionCodes.size < 32) this.exceptionCodes.add(safeCode ?? 'BROWSER_EXCEPTION_REDACTED');
      await this.logger.emit({ source: 'browser', level: exception ? 'ERROR' : 'INFO',
        eventCode: exception ? (safeCode ?? 'BROWSER_EXCEPTION_REDACTED') : 'BROWSER_CONSOLE_REDACTED' });
    }
  }
  disconnected() {
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new RunnerError('CDP_DISCONNECTED')); }
    this.pending.clear(); this.requests.clear();
    if (this.channel !== 'FAILED') this.channel = 'NOT_ATTACHED';
  }
  close() { this.socket?.close(); this.disconnected(); this.socket = null; }
}
