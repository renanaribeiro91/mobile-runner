import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const FOUND = { at: { x: 200.4, y: 450 }, name: 'button.principal', width: 60, height: 20, box: { x: 300, y: 880, w: 120, h: 40 } };
function setup({ via = 'cdp', found = FOUND, noLocation = false, hit = true } = {}) {
  const sent = [], pushed = [];
  const link = { command: async (method, params) => {
    sent.push([method, params]);
    if (method === 'Runtime.evaluate') return { result: { value: params.expression.includes('elementAt') ? JSON.stringify(found) : hit } };
    if (method === 'DOM.getNodeForLocation') { if (noLocation) throw new Error('not found'); return { backendNodeId: 77 }; }
    return {};
  }, subscribe: () => () => {} };
  const inspector = createInspector({ hub: { push: (...args) => { pushed.push(args); return true; } }, linkOf: async () => ({ link, via }), databasesOf: async () => undefined, openCopy: async () => { throw new Error('none'); } });
  return { inspector, sent, pushed, pick: (action, more = {}) => inspector.pick({ sessionId: SESSION, action, x: 400, y: 900, width: 1080, height: 2400, ...more }) };
}

for (const via of ['cdp', 'agent']) test(`passar o mouse custa uma pergunta só à página e devolve onde contornar (${via})`, async () => {
  const { pick, sent } = setup({ via });
  const { at, ...outline } = FOUND;
  assert.deepEqual(await pick('hover'), { ok: true, ...outline });
  assert.deepEqual(sent.map(([method]) => method), ['Runtime.evaluate']);
  assert.match(sent[0][1].expression, /\(400, 900, 1080, 2400\)$/);
});

test('sem elemento sob o ponto não há o que contornar, e não falha', async () => {
  assert.deepEqual(await setup({ found: { at: { x: 1, y: 1 } } }).pick('hover'), { ok: false });
});

test('clicar entrega ao painel Elementos o nó do ponto da página, como se tivesse sido escolhido lá', async () => {
  const { pick, sent, pushed } = setup();
  assert.deepEqual(await pick('select'), { ok: true });
  assert.deepEqual(sent.at(-1), ['DOM.getNodeForLocation', { x: 200, y: 450, includeUserAgentShadowDOM: false }]);
  assert.deepEqual(pushed, [[SESSION, 'Overlay.inspectNodeRequested', { backendNodeId: 77 }]]);
});

test('iPhone: clicar seleciona pelo modo de inspeção do próprio agente: liga, faz o ponteiro passar e clicar no ponto e desliga', async () => {
  const { pick, sent, pushed } = setup({ via: 'agent' });
  assert.deepEqual(await pick('select'), { ok: true });
  assert.deepEqual(pushed, [], 'o aviso ao painel vem do próprio agente, não do Runner');
  assert.deepEqual(sent.slice(-3).map(([method, params]) => [method, params.mode]), [['Overlay.setInspectMode', 'searchForNode'], ['Runtime.evaluate', undefined], ['Overlay.setInspectMode', 'none']]);
  assert.match(sent.at(-2)[1].expression, /clientX: 200, clientY: 450/);
});

test('parar encerra o modo do painel sem perguntar nada à página', async () => {
  const { pick, sent, pushed } = setup();
  assert.deepEqual(await pick('stop'), { ok: true });
  assert.deepEqual([sent, pushed], [[], [[SESSION, 'Overlay.inspectModeCanceled', {}]]]);
});

test('página que não informa o elemento sob um ponto recusa com o motivo', async () => {
  await assert.rejects(setup({ noLocation: true }).pick('select'), error => error.code === 'INSPECTOR_UNAVAILABLE' && /painel Elementos/.test(error.details.reason));
});
