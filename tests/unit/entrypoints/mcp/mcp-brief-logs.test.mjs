import test from 'node:test';
import assert from 'node:assert/strict';
import { briefLogsText } from '../../../../src/entrypoints/mcp/presentation/log-text.mjs';

test('logs sem filtro contam os arquivos do app que carregaram bem; erro, chamada de API e console continuam inteiros', () => {
  const event = (id, message, channel = 'http') => ({ id, ts: '2026-12-28T10:00:00.000Z', channel, severity: 'info', message, detail: {} });
  const options = { full: false, forward: false };
  const text = briefLogsText([event('1', 'GET 200 /app/main.4f.js · 30 ms'), event('2', 'GET 200 /fonte.woff2?v=2 · 3 ms'), event('3', 'GET 404 /falta.js · 3 ms'), event('4', 'GET 200 /api/pedidos · 9 ms'), event('5', 'GET 200 /x.js', 'console')], options);
  for (const kept of ['/falta.js', '/api/pedidos', 'console info GET 200 /x.js', '2 arquivos do app carregaram']) assert.ok(text.includes(kept), kept);
  assert.ok(!text.includes('main.4f'));
  assert.match(briefLogsText([event('9', 'GET 200 /a.css · 1 ms')], options), /1 arquivo do app carregou[\s\S]*Último id: 9/);
});
