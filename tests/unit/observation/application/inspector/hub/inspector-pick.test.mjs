import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
function setup({ via = 'cdp', dpr = 2, noLocation = false } = {}) {
  const sent = [], pushed = [];
  const link = { command: async (method, params) => {
    sent.push([method, params]);
    if (method === 'Runtime.evaluate') return { result: { value: dpr } };
    if (method === 'DOM.getNodeForLocation') { if (noLocation) throw new Error('not found'); return { backendNodeId: 77 }; }
    return {};
  }, subscribe: () => () => {} };
  const inspector = createInspector({ hub: { push: (...args) => { pushed.push(args); return true; } }, linkOf: async () => ({ link, via }), databasesOf: async () => undefined, openCopy: async () => { throw new Error('none'); } });
  return { inspector, sent, pushed };
}

test('passar o mouse na tela espelhada contorna na página o elemento sob o ponto, com as coordenadas da tela convertidas para pixels CSS', async () => {
  const { inspector, sent } = setup({ dpr: 2 });
  assert.deepEqual(await inspector.pick({ sessionId: SESSION, action: 'hover', x: 400, y: 900 }), { ok: true });
  assert.deepEqual(sent.find(([m]) => m === 'DOM.getNodeForLocation')[1], { x: 200, y: 450, includeUserAgentShadowDOM: false });
  assert.equal(sent.at(-1)[0], 'Overlay.highlightNode');
  assert.equal(sent.at(-1)[1].backendNodeId, 77);
});

test('no iPhone (agente do Live Reload) a tela já está em pontos: sem divisão pela densidade', async () => {
  const { inspector, sent } = setup({ via: 'agent', dpr: 3 });
  await inspector.pick({ sessionId: SESSION, action: 'hover', x: 120, y: 300 });
  assert.ok(sent.some(([m, params]) => m === 'Runtime.evaluate' && params.expression === 'document.elementFromPoint(120, 300)'));
});

test('clicar seleciona: tira o contorno e entrega o nó ao painel Elementos como se tivesse sido escolhido lá', async () => {
  const { inspector, sent, pushed } = setup();
  assert.deepEqual(await inspector.pick({ sessionId: SESSION, action: 'select', x: 10, y: 10 }), { ok: true });
  assert.deepEqual(pushed, [[SESSION, 'Overlay.inspectNodeRequested', { backendNodeId: 77 }]]);
  assert.ok(sent.some(([m]) => m === 'Overlay.hideHighlight'));
  await inspector.pick({ sessionId: SESSION, action: 'stop' });
  assert.equal(sent.at(-1)[0], 'Overlay.hideHighlight');
});

test('página que não informa o elemento sob um ponto recusa com o motivo', async () => {
  const { inspector } = setup({ noLocation: true });
  await assert.rejects(inspector.pick({ sessionId: SESSION, action: 'hover', x: 1, y: 1 }), error => error.code === 'INSPECTOR_UNAVAILABLE' && /painel Elementos/.test(error.details.reason));
});

test('o contorno só aparece com DOM e Overlay ligados, e mover o ponteiro não repete a leitura da densidade nem o ligar', async () => {
  const { inspector, sent } = setup({ dpr: 2 });
  for (const x of [10, 20, 30]) await inspector.pick({ sessionId: SESSION, action: 'hover', x, y: 5 });
  const methods = sent.map(([m]) => m);
  assert.deepEqual(methods.slice(0, 3).sort(), ['DOM.enable', 'Overlay.enable', 'Runtime.evaluate']);
  assert.equal(methods.filter(m => m === 'Overlay.enable').length, 1);
  assert.equal(methods.filter(m => m === 'Runtime.evaluate').length, 1);
  assert.equal(methods.filter(m => m === 'Overlay.highlightNode').length, 3);
});

function setupAgent({ objectId = 'obj-1', hit = true } = {}) {
  const sent = [], pushed = [];
  const link = { command: async (method, params) => {
    sent.push([method, params]);
    if (method === 'Runtime.evaluate') return params.returnByValue ? { result: { value: hit } } : { result: objectId ? { objectId } : { value: null } };
    return {};
  }, subscribe: () => () => {} };
  const inspector = createInspector({ hub: { push: (...args) => { pushed.push(args); return true; } }, linkOf: async () => ({ link, via: 'agent' }), databasesOf: async () => undefined, openCopy: async () => { throw new Error('none'); } });
  return { inspector, sent, pushed };
}

test('iPhone: o agente não tem DOM.getNodeForLocation; o elemento sob o ponto vem da página e o contorno é desenhado nela, sem deixar objeto para trás', async () => {
  const { inspector, sent } = setupAgent();
  assert.deepEqual(await inspector.pick({ sessionId: SESSION, action: 'hover', x: 120.4, y: 300 }), { ok: true });
  assert.equal(sent.some(([m]) => m === 'DOM.getNodeForLocation'), false);
  assert.equal(sent.find(([m]) => m === 'Runtime.evaluate')[1].expression, 'document.elementFromPoint(120, 300)');
  const [, highlight] = sent.find(([m]) => m === 'Overlay.highlightNode');
  assert.equal(highlight.objectId, 'obj-1');
  assert.equal(highlight.highlightConfig.showInfo, true);
  assert.ok(sent.some(([m, params]) => m === 'Runtime.releaseObjectGroup' && params.objectGroup === 'runner-pick'));
});

test('iPhone: clicar seleciona pelo modo de inspeção do próprio agente: liga, faz o ponteiro passar e clicar no ponto e desliga', async () => {
  const { inspector, sent, pushed } = setupAgent();
  assert.deepEqual(await inspector.pick({ sessionId: SESSION, action: 'select', x: 10.2, y: 20 }), { ok: true });
  assert.deepEqual(pushed, [], 'o aviso ao painel vem do próprio agente, não do Runner');
  const methods = sent.map(([m]) => m);
  assert.deepEqual(methods.slice(-3), ['Overlay.setInspectMode', 'Runtime.evaluate', 'Overlay.setInspectMode']);
  assert.equal(sent.at(-3)[1].mode, 'searchForNode');
  assert.equal(sent.at(-1)[1].mode, 'none');
  assert.match(sent.at(-2)[1].expression, /clientX: 10, clientY: 20/);
});

test('iPhone: sem elemento sob o ponto não contorna nada e não falha', async () => {
  const { inspector, sent } = setupAgent({ objectId: null });
  assert.deepEqual(await inspector.pick({ sessionId: SESSION, action: 'hover', x: 1, y: 1 }), { ok: false });
  assert.equal(sent.some(([m]) => m === 'Overlay.highlightNode'), false);
});
