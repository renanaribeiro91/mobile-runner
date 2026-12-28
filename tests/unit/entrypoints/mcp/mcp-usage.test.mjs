import test from 'node:test';
import assert from 'node:assert/strict';
import { traceCall } from '../../../../src/entrypoints/mcp/server/calls/call-trace.mjs';
import { briefLogsText } from '../../../../src/entrypoints/mcp/presentation/log-text.mjs';

const tool = { name: 'device_observe', annotations: { title: 'Ler a tela' } };
const env = { CLAUDE_CODE_SESSION_ID: 'conversa', CLAUDE_CONFIG_DIR: '/perfil' };

test('a chamada é ligada à sessão que usou, ou à que ela abriu, e nada do conteúdo é contado', async () => {
  const told = [];
  const call = async (channel, payload) => { if (channel === 'agents.call') told.push(payload); return channel === 'session.start' ? { id: 'nova' } : channel === 'session.rerun' ? { started: { id: 'refeita' } } : {}; };
  const run = async (steps, params = { _meta: { 'claudecode/toolUseId': 't1' } }, from = env, client) => { const trace = traceCall(params, tool, call, client, from); for (const [channel, payload] of steps) await trace.call(channel, payload); trace.tell(); };
  await run([['device.observe', { sessionId: 'a', text: 'segredo' }]]);
  await run([['session.stop', { sessionId: 'a' }], ['session.start', {}]]);
  await run([['session.rerun', { sessionId: 'a' }]]);
  await run([['devices.list', {}]]);
  await run([['device.observe', { sessionId: 'a' }]], {}, {}, 'outro-cliente');
  await run([['device.observe', { sessionId: 'a' }]], {}, {});
  const traced = { action: 'Ler a tela', call: 't1', conversation: 'conversa', configDir: '/perfil' };
  assert.deepEqual(told, [{ sessionId: 'a', ...traced }, { sessionId: 'nova', ...traced }, { sessionId: 'refeita', ...traced }, { sessionId: 'a', action: 'Ler a tela' }]);
});

test('logs sem filtro contam os arquivos do app que carregaram bem; erro, chamada de API e console continuam inteiros', () => {
  const event = (id, message, channel = 'http') => ({ id, ts: '2026-12-28T10:00:00.000Z', channel, severity: 'info', message, detail: {} });
  const options = { full: false, forward: false };
  const text = briefLogsText([event('1', 'GET 200 /app/main.4f.js · 30 ms'), event('2', 'GET 200 /fonte.woff2?v=2 · 3 ms'), event('3', 'GET 404 /falta.js · 3 ms'), event('4', 'GET 200 /api/pedidos · 9 ms'), event('5', 'GET 200 /x.js', 'console')], options);
  for (const kept of ['/falta.js', '/api/pedidos', 'console info GET 200 /x.js', '2 arquivos do app carregaram']) assert.ok(text.includes(kept), kept);
  assert.ok(!text.includes('main.4f'));
  assert.match(briefLogsText([event('9', 'GET 200 /a.css · 1 ms')], options), /1 arquivo do app carregou[\s\S]*Último id: 9/);
});
