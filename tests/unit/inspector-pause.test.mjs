import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createInspectorHub } from '../../src/infrastructure/inspector/hub.mjs';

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
