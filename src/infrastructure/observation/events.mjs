import { open, rename, stat } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { ownedPath } from '../security/paths.mjs';
import { requireCondition } from '../../domain/errors.mjs';

const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value) ? value : 'REDACTED';
const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
export function sanitizeEvent(event) {
  const result = {};
  for (const key of ['stepId', 'source', 'level', 'eventCode', 'status', 'operationId', 'recommendedAction', 'evidenceRef']) {
    if (event[key] !== undefined) result[key] = safeId(event[key]);
  }
  for (const key of ['durationMs', 'bytes', 'count', 'httpStatus']) if (number(event[key]) !== undefined) result[key] = event[key];
  // An HTTP record may include only enumerated method/category metadata, never
  // raw hostnames or path/URL/query. The log sink still rejects arbitrary fields.
  if (result.source === 'http') {
    if (['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS', 'OTHER'].includes(event.method)) result.method = event.method;
    if (['host', 'remote', 'backend', 'external', 'local'].includes(event.host)) result.host = event.host;
  }
  // No URL, raw text, headers, body, stack, input, event payload or exception message survives this boundary.
  return result;
}

export function createLogger({ sessionRoot, sessionId, terminal = line => process.stderr.write(line), persist = true, maxBytes = 1024 ** 2, maxQueue = 256, onEvent }) {
  let sequence = 0; const queue = []; let draining; let failure; let dropped = 0; let degraded = false;
  requireCondition(maxBytes >= 1024 && maxQueue > 0, 'LOG_BUDGET_INVALID');
  async function append(event) {
    const record = { schemaVersion: 1, timestampUtc: new Date().toISOString(), monotonicSequence: ++sequence, sessionId: safeId(sessionId), ...sanitizeEvent(event) };
    const line = JSON.stringify(record) + '\n';
    requireCondition(Buffer.byteLength(line) <= maxBytes, 'LOG_RECORD_EXCEEDS_BUDGET');
    if (persist) {
      const file = await ownedPath(sessionRoot, 'logs/events.jsonl');
      let size = 0;
      try { size = (await stat(file)).size; } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (size + Buffer.byteLength(line) > maxBytes) {
        const previous = await ownedPath(sessionRoot, 'logs/events.previous.jsonl');
        await rename(file, previous);
      }
      const handle = await open(file, 'a', 0o600);
      try { await handle.writeFile(line); } finally { await handle.close(); }
    }
    terminal(line);
    if (onEvent) await onEvent(record);
  }
  async function drain() {
    while (queue.length || dropped) {
      if (dropped) { const count = dropped; dropped = 0; await append({ source: 'runner', level: 'WARN', eventCode: 'LOG_EVENTS_DROPPED', count }); }
      if (queue.length) await append(queue.shift());
    }
  }
  function start() {
    if (!draining) draining = drain().catch(error => { failure = error; degraded = true; }).finally(() => { draining = undefined; });
  }
  return {
    async emit(event) {
      if (failure) throw failure;
      const critical = ['ERROR', 'SECURITY', 'STATE'].includes(event.level);
      while (queue.length >= maxQueue) {
        if (!critical) { dropped++; degraded = true; start(); return; }
        // Caller must await critical events; backpressure is explicit, never silently discard errors.
        await draining;
        if (failure) throw failure;
      }
      queue.push(sanitizeEvent(event)); start();
      if (critical) { await draining; if (failure) throw failure; }
    },
    async flush() { while (draining) await draining; if (failure) throw failure; },
    status() { return degraded ? 'OBSERVABILITY_DEGRADED' : 'ACTIVE'; },
  };
}

export function httpMetadata(event, knownHosts = {}) {
  let host = 'external';
  try { host = knownHosts[new URL(event.url).hostname] ?? host; } catch { /* no untrusted URL in diagnostics */ }
  return { source: 'http', eventCode: 'HTTP_METADATA', status: safeId(event.failure ?? 'OBSERVED'),
    operationId: safeId(event.operationId ?? 'unknown'), host: safeId(host), method: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'].includes(event.method) ? event.method : 'OTHER',
    httpStatus: number(event.status), durationMs: number(event.durationMs), bytes: number(event.bytes) };
}
export function causalStatus(levels) {
  const observed = ['A', 'B', 'C', 'D', 'E', 'F'].filter(level => levels.includes(level));
  return { observed, delivery: observed.includes('F') ? 'BACKEND_CONFIRMED' : 'ANALYTICS_DELIVERY_NOT_VERIFIED' };
}
export function benchmark(samples, { warmups = 3, baseline } = {}) {
  requireCondition(samples.every(v => Number.isFinite(v) && v >= 0), 'METRIC_INVALID');
  const values = samples.slice(warmups).sort((a, b) => a - b);
  const percentile = p => values[Math.max(0, Math.ceil(values.length * p) - 1)];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { samples: values.length, status: values.length < 10 ? 'NOT_RUN' : baseline === undefined ? 'PERFORMANCE_NOT_BASELINED' : 'MEASURED',
    p50: values.length >= 10 ? percentile(0.5) : null, p95: values.length >= 20 ? percentile(0.95) : null,
    variance: values.length >= 10 ? values.reduce((sum, x) => sum + (x - mean) ** 2, 0) / values.length : null };
}
export async function timed(action) { const start = performance.now(); const value = await action(); return { value, durationMs: performance.now() - start }; }
