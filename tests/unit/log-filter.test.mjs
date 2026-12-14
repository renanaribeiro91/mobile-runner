import test from 'node:test';
import assert from 'node:assert/strict';
import { chipCounts, passesFilter } from '../../ui/src/features/sessions/log-model.ts';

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
