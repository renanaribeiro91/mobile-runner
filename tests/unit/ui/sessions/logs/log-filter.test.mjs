import test from 'node:test';
import assert from 'node:assert/strict';
import { chipCounts, httpParts, passesFilter, tidy } from '../../../../../ui/src/features/sessions/logs/reading/model/log-model.ts';

const log = (channel, severity, message, code) => ({ sessionId: 's', ts: '2026-01-01T00:00:00Z', channel, severity, message, ...(code ? { code } : {}) });
const events = [log('console', 'error', 'falha ao salvar'), log('http', 'error', 'GET 500 /salvar'), log('console', 'info', 'salvo'), log('runner', 'warn', 'falha ao abrir'), log('build', 'info', 'compilou')];
const none = new Set();
const filter = (extra = {}) => ({ levels: none, origins: none, needle: '', ...extra });

test('a contagem dos chips respeita a busca: é o que o clique mostra', () => {
  const counts = chipCounts(events, filter({ needle: 'falha' }));
  assert.deepEqual([counts.levels.error, counts.levels.warn, counts.levels.info], [1, 1, 0]);
  assert.deepEqual([counts.origins.console, counts.origins.runner, counts.origins.http, counts.origins.build], [1, 1, 0, 0]);
  for (const level of ['error', 'warn', 'info', 'debug']) {
    assert.equal(counts.levels[level], events.filter(item => passesFilter(item, filter({ needle: 'falha', levels: new Set([level]) }))).length);
  }
});

test('cada chip conta sob o outro filtro, sem contar o próprio grupo', () => {
  const counts = chipCounts(events, filter({ levels: new Set(['error']), origins: new Set(['console']) }));
  assert.equal(counts.levels.info, 1, 'sob a origem Console, Info tem "salvo"');
  assert.equal(counts.levels.error, 1);
  assert.equal(counts.origins.http, 1, 'sob o nível Erro, Rede tem uma linha');
  assert.equal(counts.origins.runner, 0);
});

test('requisição via service worker mantém caminho, query e tempo limpos na lista', () => {
  const parts = httpParts(log('http', 'info', 'GET 200 /v1/items?page=2 · 12 ms · via service worker'));
  assert.deepEqual([parts.path, parts.query, parts.ms, parts.status], ['/v1/items', '?page=2', '12', '200']);
  assert.equal(httpParts(log('http', 'info', 'GET 200 /v1/items · 12 ms')).path, '/v1/items');
});

test('linha de sistema (trace) fica fora da lista por padrão e aparece ao escolher Depuração; do nativo, só o erro aparece sem escolher; os chips contam o que o clique mostra', () => {
  const rows = [log('ios', 'trace', 'container_query_t'), log('ios', 'info', 'Dynatrace On'), log('ios', 'error', 'falha do sistema que afeta o app')];
  assert.deepEqual(rows.filter(item => passesFilter(item, filter())).map(item => item.message), ['falha do sistema que afeta o app']);
  assert.deepEqual(rows.filter(item => passesFilter(item, filter({ origins: new Set(['ios']) }))).map(item => item.message), ['Dynatrace On', 'falha do sistema que afeta o app']);
  assert.deepEqual(rows.filter(item => passesFilter(item, filter({ levels: new Set(['debug']) }))).map(item => item.message), ['container_query_t']);
  assert.equal(chipCounts(rows, filter()).origins.ios, 2);
  assert.equal(chipCounts(rows, filter()).levels.debug, 1);
});

test('"Mostrar só isso" e "Esconder isso": só o valor escolhido; dois "só" do mesmo campo somam; esconder tira', () => {
  const http = (status, host) => ({ ...log('http', 'info', `GET ${status} /a · 3 ms`), detail: { host } });
  const lines = [http(200, 'a.com'), http(500, 'a.com'), http(404, 'b.com'), log('console', 'error', 'x')];
  const shown = facets => lines.filter(line => passesFilter(line, filter({ facets })));
  assert.equal(shown([{ key: 'status', value: '500', mode: 'only' }]).length, 1);
  assert.equal(shown([{ key: 'status', value: '500', mode: 'only' }, { key: 'status', value: '404', mode: 'only' }]).length, 2);
  assert.equal(shown([{ key: 'host', value: 'a.com', mode: 'hide' }]).length, 2);
  assert.equal(shown([{ key: 'origin', value: 'http', mode: 'only' }, { key: 'status', value: '200', mode: 'hide' }]).length, 2);
  assert.equal(shown([{ key: 'level', value: 'error', mode: 'only' }]).length, 1);
});

test('o log nativo fica fora da lista por padrão (o erro dele não), aparece no chip dele, na busca e ao salvar, e o chip conta todos', () => {
  const rows = [
    { channel: 'console', severity: 'info', message: 'app pronto', ts: '1' },
    { channel: 'ios', severity: 'info', message: 'SQLitePlugin init', ts: '2' },
    { channel: 'android', severity: 'error', message: 'ActivityManager', ts: '3' },
  ];
  const base = { levels: new Set(), origins: new Set(), needle: '' };
  assert.deepEqual(rows.filter(item => passesFilter(item, base)).map(item => item.message), ['app pronto', 'ActivityManager']);
  assert.deepEqual(rows.filter(item => passesFilter(item, { ...base, origins: new Set(['ios']) })).map(item => item.message), ['SQLitePlugin init']);
  assert.deepEqual(rows.filter(item => passesFilter(item, { ...base, needle: 'sqlite' })).map(item => item.message), ['SQLitePlugin init']);
  assert.equal(rows.filter(item => passesFilter(item, { ...base, native: true })).length, 3);
  assert.equal(chipCounts(rows, base).origins.ios, 1);
});

test('as chamadas de plugin que a ponte do Capacitor escreve no console ficam ocultas até marcar App; o console do próprio app continua à vista', () => {
  const group = path => ({ group: { path, collapsed: true, start: path.length === 1 } });
  const rows = [
    { channel: 'console', severity: 'info', message: 'native CapacitorSQLite.query (#2388)', detail: group(['native CapacitorSQLite.query (#2388)']), ts: '1' },
    { channel: 'console', severity: 'info', message: '{ statement: "select" }', detail: { group: { path: ['native CapacitorSQLite.query (#2388)'] } }, ts: '2' },
    { channel: 'console', severity: 'info', message: 'result FirebaseAnalytics.logEvent (#2390)', detail: group(['result FirebaseAnalytics.logEvent (#2390)']), ts: '3' },
    { channel: 'console', severity: 'info', message: 'request https://api.exemplo.com/v1/itens', ts: '4' },
    { channel: 'console', severity: 'error', message: 'result CapacitorSQLite.open (#2391)', detail: group(['result CapacitorSQLite.open (#2391)']), ts: '5' },
    { channel: 'console', severity: 'info', message: 'native app pronto', ts: '6' },
  ];
  const base = { levels: new Set(), origins: new Set(), needle: '' };
  assert.deepEqual(rows.filter(item => passesFilter(item, base)).map(item => item.ts), ['4', '5', '6']);
  assert.equal(rows.filter(item => passesFilter(item, { ...base, origins: new Set(['console']) })).length, 6);
  assert.deepEqual(rows.filter(item => passesFilter(item, { ...base, needle: 'firebase' })).map(item => item.ts), ['3']);
  assert.equal(chipCounts(rows, base).origins.console, 6);
});

test('linha longa sem espaço não trava a lista e o caminho de dependência continua encurtado', () => {
  const hash = 'f'.repeat(64);
  assert.equal(tidy(`em /u/.mobile-runner/deps/${hash}/node_modules/pkg/i.js:3`), 'em node_modules/pkg/i.js:3');
  const started = performance.now();
  tidy('{"token":"' + 'a'.repeat(200000) + '"}');
  assert.ok(performance.now() - started < 50);
});
