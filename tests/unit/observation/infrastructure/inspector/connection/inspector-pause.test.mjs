import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createInspectorHub } from '../../../../../../src/contexts/observation/infrastructure/inspector/connection/hub.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('com o inspetor fora de vista a página não alimenta o frontend; ao voltar, a alimentação volta e o frontend relê o documento', async () => {
  const hub = createInspectorHub({ assetsDir: await mkdtemp(path.join(os.tmpdir(), 'hub-')) });
  let emit = () => {}, subscribers = 0;
  const link = { command: async () => ({}), subscribe: handler => { subscribers++; emit = handler; return () => { subscribers--; emit = () => {}; }; } };
  const { url } = await hub.open(SESSION, link);
  const address = new URL(url);
  const socket = new WebSocket(`ws://${address.searchParams.get('ws')}`, { headers: { origin: `http://${address.host}` } });
  const heard = [];
  socket.on('message', raw => heard.push(JSON.parse(String(raw)).method));
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  const settle = () => new Promise(resolve => setTimeout(resolve, 40));
  try {
    emit('DOM.childNodeInserted', {}); await settle();
    assert.deepEqual(heard, ['DOM.childNodeInserted']);
    hub.pause(SESSION, true);
    assert.equal(subscribers, 0);
    emit('DOM.childNodeInserted', {}); await settle();
    assert.deepEqual(heard, ['DOM.childNodeInserted']);
    hub.pause(SESSION, false); await settle();
    assert.equal(subscribers, 1);
    assert.deepEqual(heard, ['DOM.childNodeInserted', 'DOM.documentUpdated']);
    hub.pause(SESSION, false); await settle();
    assert.equal(subscribers, 1, 'retomar duas vezes não assina duas');
    emit('CSS.styleSheetChanged', {}); await settle();
    assert.equal(heard.at(-1), 'CSS.styleSheetChanged');
  } finally { socket.close(); await hub.closeAll(); }
});

test('o contorno e a escolha do seletor só falam com um frontend conectado', async () => {
  const hub = createInspectorHub({ assetsDir: await mkdtemp(path.join(os.tmpdir(), 'hub-')) });
  await hub.open(SESSION, { command: async () => ({}), subscribe: () => () => {} });
  try { assert.equal(hub.push(SESSION, 'Overlay.inspectNodeRequested', { backendNodeId: 1 }), false); } finally { await hub.closeAll(); }
});

test('a seta do painel Elementos avisa o Runner de ligar e desligar a escolha na tela espelhada, e o pedido segue para a página', async () => {
  const modes = [], sent = [];
  const hub = createInspectorHub({ assetsDir: await mkdtemp(path.join(os.tmpdir(), 'hub-')), onInspectMode: (id, on) => modes.push([id, on]) });
  const link = { command: async method => { sent.push(method); return {}; }, subscribe: () => () => {} };
  const { url } = await hub.open(SESSION, link);
  const address = new URL(url);
  const socket = new WebSocket(`ws://${address.searchParams.get('ws')}`, { headers: { origin: `http://${address.host}` } });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  try {
    socket.send(JSON.stringify({ id: 1, method: 'Overlay.setInspectMode', params: { mode: 'searchForNode', highlightConfig: {} } }));
    socket.send(JSON.stringify({ id: 2, method: 'Overlay.setInspectMode', params: { mode: 'none', highlightConfig: {} } }));
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(modes, [[SESSION, true], [SESSION, false]]);
    assert.deepEqual(sent, ['Overlay.setInspectMode', 'Overlay.setInspectMode']);
  } finally { socket.close(); await hub.closeAll(); }
});

test('encerrar outra sessão enquanto o primeiro inspetor abre não deixa um servidor para trás', async () => {
  const hub = createInspectorHub({ assetsDir: await mkdtemp(path.join(os.tmpdir(), 'hub-')) });
  const link = { command: async () => ({}), subscribe: () => () => {} };
  const opening = hub.open(SESSION, link);
  await hub.close('outra-sessao');
  const first = new URL((await opening).url).host;
  const second = new URL((await hub.open('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', link)).url).host;
  await hub.closeAll();
  assert.equal(second, first);
  await assert.rejects(fetch(`http://${first}/`));
});
