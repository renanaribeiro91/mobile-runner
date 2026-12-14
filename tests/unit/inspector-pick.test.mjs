import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../src/application/inspector.mjs';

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
  assert.deepEqual(sent.find(([m]) => m === 'DOM.getNodeForLocation')[1], { x: 120, y: 300, includeUserAgentShadowDOM: false });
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
