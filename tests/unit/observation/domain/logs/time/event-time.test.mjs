import test from 'node:test';
import assert from 'node:assert/strict';
import { happenedAt } from '../../../../../../src/contexts/observation/domain/logs/time/event-time.mjs';
import { createCollector } from '../../../../../../src/contexts/observation/infrastructure/capture/collection/collector/cdp-collector.mjs';

test('o que a página relatou é datado por quando aconteceu, não por quando chegou', () => {
  assert.equal(happenedAt({ age: 400 }, 10_000), 9_600);
  for (const age of [undefined, 0, -5, 'x', 7_200_000]) assert.equal(happenedAt({ age }, 10_000_000), 10_000_000);
});

test('todo evento da janela sai do lote com a idade dele', async () => {
  const batches = [];
  const collector = createCollector({ command: async () => ({}), emit: events => batches.push(...events), flushMs: 60 });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'oi' }] });
  for (let i = 0; i < 50 && !batches.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(batches[0].age >= 40 && batches[0].age < 1000, String(batches[0]?.age));
});
