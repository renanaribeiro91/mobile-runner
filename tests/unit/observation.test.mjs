import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../helpers.mjs';
import { createLogger, sanitizeEvent, httpMetadata, causalStatus, benchmark } from '../../src/infrastructure/observation/events.mjs';
import { probeTransport } from '../../src/infrastructure/federation/probe.mjs';

test('HTTP metadata and logger envelope drop query, identifiers, input, headers and bodies', () => {
  const event = httpMetadata({ url: 'https://example.test/person/12345678901?token=SECRET', method: 'GET', status: 200, body: 'SECRET', headers: { Authorization: 'SECRET' } });
  assert.equal(event.httpStatus, 200); assert.equal(event.host, 'external');
  assert(!JSON.stringify(event).includes('SECRET')); assert(!JSON.stringify(event).includes('12345678901'));
  assert.deepEqual(sanitizeEvent({ message: 'SECRET', causeChain: 'SECRET', status: 'bad\nSECRET', body: 'SECRET' }), { status: 'REDACTED' });
});
test('100k-event burst: bounded queue and disk, loss counted, error retained, no raw secret fragments', async t => {
  const base = await fixture(t); await mkdir(path.join(base, 'logs'));
  const logger = createLogger({ sessionRoot: base, sessionId: 'fixture', terminal: () => {}, maxBytes: 4096, maxQueue: 8 });
  for (let i = 0; i < 100000; i++) await logger.emit({ level: 'INFO', eventCode: 'CHILD_OUTPUT_REDACTED', message: i % 2 ? 'CRET' : 'SE' });
  await logger.emit({ level: 'ERROR', eventCode: 'FINAL_ERROR', message: 'SECRET' }); await logger.flush();
  assert.equal(logger.status(), 'OBSERVABILITY_DEGRADED');
  const files = await readdir(path.join(base, 'logs')); assert(files.length <= 2);
  let all = '';
  for (const file of files) {
    const full = path.join(base, 'logs', file); assert((await stat(full)).size <= 4096); assert.equal((await stat(full)).mode & 0o077, 0);
    all += await readFile(full, 'utf8');
  }
  assert(all.includes('FINAL_ERROR')); assert(all.includes('LOG_EVENTS_DROPPED')); assert(!all.includes('SECRET'));
});
test('analytics and performance require causal and measured evidence', () => {
  assert.equal(causalStatus(['A', 'C', 'E']).delivery, 'ANALYTICS_DELIVERY_NOT_VERIFIED');
  assert.equal(benchmark([1, 2, 3]).status, 'NOT_RUN');
  const result = benchmark(Array.from({ length: 23 }, (_, i) => i + 1));
  assert.equal(result.samples, 20); assert.equal(result.p50, 13); assert.equal(result.p95, 22);
  assert.equal(result.status, 'PERFORMANCE_NOT_BASELINED');
});
test('concurrent critical logs apply backpressure without losing errors', async t => {
  const base = await fixture(t); await mkdir(path.join(base, 'logs'));
  const records = [];
  const logger = createLogger({ sessionRoot: base, sessionId: 'fixture', terminal: line => records.push(JSON.parse(line)), maxBytes: 4096, maxQueue: 2 });
  await Promise.all(Array.from({ length: 100 }, () => logger.emit({ level: 'ERROR', eventCode: 'CRITICAL_ERROR' })));
  await logger.flush();
  assert.equal(records.filter(r => r.eventCode === 'CRITICAL_ERROR').length, 100);
  assert.equal(logger.status(), 'ACTIVE');
});
test('remote HTTP 200 is never startup; redirects, MIME, transport failures differ', async () => {
  const pin = { url: 'http://127.0.0.1:4201/remoteEntry.js', source: 'local', version: 'fixture' };
  const result = await probeTransport(pin, { fetchImpl: async () => new Response('code', { headers: { 'content-type': 'text/javascript' } }) });
  assert.equal(result.readiness, 'NOT_READY'); assert.equal(result.startup, 'NOT_RUN');
  await assert.rejects(probeTransport(pin, { fetchImpl: async () => new Response('', { status: 302 }) }), { code: 'REMOTE_REDIRECT_REJECTED' });
  await assert.rejects(probeTransport(pin, { fetchImpl: async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }) }), { code: 'REMOTE_MIME_INVALID' });
  await assert.rejects(probeTransport(pin, { fetchImpl: async () => { throw Object.assign(new Error('SECRET'), { cause: { code: 'ECONNREFUSED' } }); } }), { code: 'CONNECTION_REFUSED' });
});
