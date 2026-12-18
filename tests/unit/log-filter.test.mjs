import test from 'node:test';
import assert from 'node:assert/strict';
import { chipCounts, httpParts, passesFilter } from '../../ui/src/features/sessions/log-model.ts';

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

test('linha de sistema (trace) fica fora da lista por padrão e aparece ao escolher Depuração; os chips contam o que o clique mostra', () => {
  const rows = [log('ios', 'trace', 'container_query_t'), log('ios', 'info', 'Dynatrace On'), log('ios', 'error', 'falha do sistema que afeta o app')];
  assert.deepEqual(rows.filter(item => passesFilter(item, filter())).map(item => item.message), ['Dynatrace On', 'falha do sistema que afeta o app']);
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
