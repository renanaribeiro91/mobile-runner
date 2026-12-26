import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from '../../../../support/core/helpers.mjs';
import { eventId, newEventId, shownLog } from '../../../../../src/contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { createLogStore } from '../../../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs';
import { observedLog } from '../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';
import { filterLogs, isFiltered, summarizeLogs } from '../../../../../src/contexts/observation/application/logs/log-query.mjs';

const at = seconds => new Date(Date.UTC(2026, 11, 3, 10, 0, seconds)).toISOString();
const http = (seconds, method, url, status, extra = {}) => ({ ...observedLog({ kind: 'http', method, url, status, durationMs: 20, ...extra }), ts: at(seconds) });

/** A session as the Runner stores it: what the page reported goes through the same conversion and the same store. */
async function session(t) {
  const root = await fixture(t), store = createLogStore({ sessionRoot: root, sessionId: 's1' });
  const events = [
    { channel: 'runner', severity: 'info', code: 'PHASE_SERVER', message: 'Servidor no ar', ts: at(0) },
    { ...observedLog({ kind: 'navigation', url: 'http://localhost:4200/home' }), ts: at(1) },
    http(2, 'GET', 'https://api.exemplo.com/v1/itens', 200, { size: 4096 }),
    http(3, 'POST', 'https://api.exemplo.com/v1/login', 401),
    http(4, 'GET', 'https://cdn.exemplo.com/logo.png', 200, { size: 900 }),
    { ...observedLog({ kind: 'console', level: 'error', text: 'TypeError: x', stack: [{ function: 'a', url: 'main.js', line: 1, column: 2 }] }), ts: at(5) },
    { ...observedLog({ kind: 'navigation', url: 'http://localhost:4200/home' }), ts: at(6) },
    http(7, 'GET', 'https://api.exemplo.com/v1/itens', 500),
    { ...observedLog({ kind: 'http', method: 'GET', url: 'https://api.exemplo.com/v1/off', failed: true }), ts: at(8) },
    { ...observedLog({ kind: 'console', level: 'log', text: 'pronto' }), ts: at(9) },
  ];
  for (const event of events) await store.append(event);
  const stored = (await store.query()).map(event => ({ ...shownLog(event), id: eventId(event) }));
  await store.close();
  return stored;
}
const lines = events => events.map(event => `${event.channel}:${event.message}`);

test('filtros de requisição: método, servidor, faixa de status e falha, e deixam de fora o que não é requisição', async t => {
  const events = await session(t);
  assert.equal(filterLogs(events, { method: 'POST' }).length, 1);
  assert.deepEqual(filterLogs(events, { host: 'CDN.' }).map(event => event.detail.size), [900]);
  assert.deepEqual(filterLogs(events, { statusMin: 400 }).map(event => event.detail.status), [401, 500]);
  assert.deepEqual(filterLogs(events, { statusMin: 200, statusMax: 299, host: 'api' }).map(event => event.detail.size), [4096]);
  assert.deepEqual(lines(filterLogs(events, { failed: true })), ['http:OTHER falhou /v1/off'].map(line => line.replace('OTHER', 'GET')));
  assert.equal(filterLogs(events, { failed: false }).length, 4);
  assert.ok(filterLogs(events, { statusMin: 100 }).every(event => event.channel === 'http'));
});

test('since e until delimitam um período por id ou por horário; sem filtro nada some', async t => {
  const events = await session(t);
  const mark = events[3].id;
  assert.deepEqual(filterLogs(events, { since: mark }).map(event => event.id), events.slice(4).map(event => event.id));
  assert.deepEqual(filterLogs(events, { until: mark }).map(event => event.id), events.slice(0, 4).map(event => event.id));
  assert.deepEqual(filterLogs(events, { since: events[1].id, until: events[3].id }).map(event => event.id), [events[2].id, events[3].id]);
  assert.equal(filterLogs(events, { since: at(5), until: at(7) }).length, 2);
  assert.equal(filterLogs(events, {}).length, events.length);
  assert.equal(isFiltered({ limit: 10 }), false);
  assert.equal(isFiltered({ until: mark }), true);
  assert.equal(isFiltered({ host: 'api' }), true);
});

test('nível mínimo, origem e texto continuam valendo junto com os de requisição', async t => {
  const events = await session(t);
  assert.deepEqual(lines(filterLogs(events, { channels: ['console'], minSeverity: 'error' })), ['console:TypeError: x']);
  assert.equal(filterLogs(events, { search: 'carregou' }).length, 0);
  assert.equal(filterLogs(events, { search: 'o app abriu' }).length, 2);
  assert.equal(filterLogs(events, { search: 'APP_NAVIGATED' }).length, 2);
  assert.equal(filterLogs(events, { channels: ['http'], minSeverity: 'warn', host: 'api' }).length, 3);
});

test('o resumo conta o período todo, acha as navegações e as requisições com erro e dá a marca para ler adiante', async t => {
  const events = await session(t);
  const all = summarizeLogs(events);
  assert.equal(all.total, 10);
  assert.deepEqual([all.from, all.to], [events[0].ts, events.at(-1).ts]);
  assert.deepEqual(all.byChannel, { runner: 3, http: 5, console: 2 });
  assert.equal(all.phase.code, 'PHASE_SERVER');
  assert.equal(all.navigations.count, 2);
  assert.equal(all.navigations.last.id, events[6].id);
  assert.deepEqual(all.failedRequests.map(event => event.detail.status ?? 'falhou'), [401, 500, 'falhou']);
  assert.deepEqual(all.consoleErrors.map(event => event.message), ['TypeError: x']);
  assert.equal(all.lastId, events.at(-1).id);
  const before = summarizeLogs(filterLogs(events, { until: events[5].id })), after = summarizeLogs(filterLogs(events, { since: events[5].id }));
  assert.deepEqual([before.navigations.count, after.navigations.count], [1, 1]);
  assert.deepEqual([before.failedRequests.length, after.failedRequests.length], [1, 2]);
  assert.deepEqual([summarizeLogs([]).lastId, summarizeLogs([]).from], [null, null]);
});

test('ids do mesmo milissegundo seguem a ordem de gravação, inclusive quando o contador passa de um para dois dígitos', () => {
  const ids = Array.from({ length: 1296 }, () => newEventId(1234567890123));
  const descents = ids.filter((id, at) => at > 0 && id < ids[at - 1]).length;
  assert.ok(descents <= 1, 'só a volta do contador pode quebrar a ordem');
  assert.match(ids[0], /^[0-9a-z]{9}-[0-9a-z]{2}$/);
});
