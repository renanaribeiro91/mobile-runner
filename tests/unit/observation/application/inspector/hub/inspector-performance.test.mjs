import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';
import { metricsFromPage, pagePerformanceExpression } from '../../../../../../src/contexts/observation/infrastructure/inspector/performance/page-performance.mjs';

const FIELDS = ['at', 'collected', 'canCollect', 'heapUsedBytes', 'heapTotalBytes', 'domNodes', 'documents', 'eventListeners', 'layouts', 'styleRecalcs', 'layoutSeconds', 'scriptSeconds', 'taskSeconds', 'loadSeconds', 'firstPaintSeconds', 'resources', 'fps'];
const WEBKIT_PAGE = { nodes: 412, documents: 2, loadMs: 830.4, firstPaintMs: 210.6, resources: 37, fps: 59.6 };
const CHROME_PAGE = { ...WEBKIT_PAGE, heapUsed: 5_242_880, heapTotal: 10_485_760 };

test('a leitura da página vira os campos do painel, em segundos e inteiros; o que o motor não expõe fica de fora', () => {
  assert.deepEqual(metricsFromPage(WEBKIT_PAGE), { heapUsedBytes: undefined, heapTotalBytes: undefined, domNodes: 412, documents: 2, loadSeconds: 0.83, firstPaintSeconds: 0.211, resources: 37, fps: 60 });
  assert.equal(metricsFromPage(CHROME_PAGE).heapUsedBytes, 5_242_880);
  assert.deepEqual(metricsFromPage({ loadMs: 0, firstPaintMs: -1, nodes: NaN, fps: undefined }), { heapUsedBytes: undefined, heapTotalBytes: undefined, domNodes: undefined, documents: undefined, loadSeconds: undefined, firstPaintSeconds: undefined, resources: undefined, fps: undefined }, 'página ainda carregando, valor inválido ou sem quadros: sem número');
  assert.deepEqual(metricsFromPage(undefined).domNodes, undefined);
});

/** The agent answers by reference; the page's own JSON.stringify turns it into the value, as the real agent does. */
const agent = raw => ({ command: async (method, params) => {
  if (method === 'Runtime.evaluate') return { result: { objectId: 'o1' } };
  if (method === 'Runtime.callFunctionOn') return { result: { value: JSON.stringify(raw) } };
  throw new Error(`${method} unimplemented`);
}, subscribe: () => () => {} });
const protocol = (metrics, raw) => ({ command: async (method, params) => {
  if (method === 'Performance.getMetrics') return { metrics };
  if (method === 'Runtime.evaluate') return { result: { value: raw } };
  return {};
}, subscribe: () => () => {} });
const inspectorOver = (link, via) => createInspector({ hub: {}, linkOf: async () => ({ link, via }), databasesOf: async () => undefined, openCopy: async () => ({}), now: () => 0 });

test('pelo agente do Live Reload o Desempenho mede a partir da página, com os mesmos campos do protocolo, e não oferece coletar lixo', async () => {
  const answer = await inspectorOver(agent(WEBKIT_PAGE), 'agent').performance({ sessionId: 's', gc: true });
  assert.deepEqual(Object.keys(answer).sort(), [...FIELDS].sort());
  assert.equal(answer.domNodes, 412); assert.equal(answer.loadSeconds, 0.83); assert.equal(answer.fps, 60);
  assert.equal(answer.heapUsedBytes, undefined, 'o WebKit não expõe a memória: o painel mostra traço');
  assert.equal(answer.canCollect, false); assert.equal(answer.collected, false);
});

test('com o protocolo do navegador, as métricas dele valem e a leitura da página completa o que ele não dá', async () => {
  const metrics = [{ name: 'JSHeapUsedSize', value: 1000 }, { name: 'Nodes', value: 99 }, { name: 'JSEventListeners', value: 7 }, { name: 'ScriptDuration', value: 0.5 }];
  const answer = await inspectorOver(protocol(metrics, CHROME_PAGE), 'cdp').performance({ sessionId: 's' });
  assert.deepEqual(Object.keys(answer).sort(), [...FIELDS].sort());
  assert.equal(answer.heapUsedBytes, 1000); assert.equal(answer.domNodes, 99); assert.equal(answer.eventListeners, 7);
  assert.equal(answer.heapTotalBytes, 10_485_760, 'o que o protocolo não trouxe vem da página');
  assert.equal(answer.resources, 37); assert.equal(answer.canCollect, true);
});

test('a leitura da página roda numa expressão só, assíncrona, sem depender do protocolo', () => {
  assert.match(pagePerformanceExpression, /^\(async function/);
  assert.match(pagePerformanceExpression, /requestAnimationFrame/);
});
