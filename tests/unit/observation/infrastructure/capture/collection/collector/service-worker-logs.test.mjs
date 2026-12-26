import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollector } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/collector/cdp-collector.mjs';
import { observedLog, requestRecord } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';
import { createServiceWorkerGroup } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/network/service-worker-group.mjs';

test('requisição respondida pelo service worker sai uma vez, marcada, no evento, na linha e no registro', async () => {
  const batches = [];
  const collector = createCollector({ command: async () => ({ body: '{}', base64Encoded: false }), emit: events => batches.push(...events), flushMs: 60000 });
  collector.onMessage('Network.requestWillBeSent', { requestId: '1', type: 'XHR', timestamp: 1, request: { method: 'GET', url: 'https://api.example.com/v1/items?page=2', headers: {} } });
  collector.onMessage('Network.responseReceived', { requestId: '1', response: { status: 200, mimeType: 'application/json', headers: {}, fromServiceWorker: true } });
  collector.onMessage('Network.loadingFinished', { requestId: '1', timestamp: 1.2, encodedDataLength: 10 });
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  collector.flush();
  assert.equal(batches.length, 1);
  assert.equal(batches[0].viaServiceWorker, true);
  const log = observedLog(batches[0]);
  assert.match(log.message, /GET 200 \/v1\/items\?page=2 · \d+ ms · via service worker$/);
  assert.equal(log.detail.viaServiceWorker, true);
  assert.equal(requestRecord(batches[0]).viaServiceWorker, true);
  assert.equal('viaServiceWorker' in requestRecord({ ...batches[0], viaServiceWorker: undefined }), false);
  collector.close();
});

test('console do service worker é reconhecido pelo script e pelo prefixo; o do app não', () => {
  const sw = observedLog({ kind: 'console', level: 'warn', text: 'cache miss', url: 'https://app.example.com/ngsw-worker.js', line: 3 });
  assert.equal(sw.detail.serviceWorker, true);
  assert.equal(observedLog({ kind: 'console', level: 'log', text: '[ServiceWorker] sync done' }).detail.serviceWorker, true);
  assert.equal(observedLog({ kind: 'console', level: 'log', text: 'pedido carregado', url: 'https://app.example.com/main.js' }).detail?.serviceWorker, undefined);
  assert.equal(observedLog({ kind: 'console', level: 'log', text: 'passou', url: 'https://app.example.com/assets.js' }).detail?.serviceWorker, undefined);
});

test('mensagens repetidas do service worker viram uma linha com contagem e a hora de cada uma; o resto passa', async () => {
  const written = [], timers = [];
  const group = createServiceWorkerGroup(item => { written.push(item); return Promise.resolve(); }, { setTimer: fn => { timers.push(fn); return { unref() {} }; } });
  const line = (message, ts, severity = 'info') => ({ channel: 'console', severity, message, ts, id: ts, detail: { serviceWorker: true, url: 'https://a.example/ngsw-worker.js' } });
  assert.equal(group.take(line('Driver: idle', '1')), true);
  assert.equal(group.take(line('Driver: idle', '2')), true);
  assert.equal(group.take(line('Driver: idle', '3', 'error')), true, 'outra gravidade é outro grupo');
  assert.equal(group.take(line('Driver: idle', '4')), true);
  assert.equal(group.take({ channel: 'console', severity: 'info', message: 'do app', detail: {} }), false);
  assert.equal(group.take({ channel: 'http', severity: 'info', message: 'GET 200 /x' }), false);
  assert.equal(written.length, 0);
  await group.flush();
  assert.equal(written.length, 2);
  const [idle, failed] = written;
  assert.equal(idle.count, 3);
  assert.deepEqual(idle.detail.times, ['1', '2', '4']);
  assert.equal(idle.ts, '1');
  assert.equal(failed.severity, 'error');
  assert.equal(failed.count, undefined);
  assert.equal(timers.length, 1, 'um só relógio para o grupo todo');
});
