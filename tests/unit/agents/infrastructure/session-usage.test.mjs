import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { createSessionUsage } from '../../../../src/contexts/agents/application/session-usage.mjs';
import { createTranscripts } from '../../../../src/contexts/agents/infrastructure/claude-transcript.mjs';
import * as files from '../../../../src/contexts/agents/infrastructure/usage-files.mjs';

const TALK = '11111111-1111-4111-8111-111111111111', NEXT = '22222222-2222-4222-8222-222222222222';
const usage = (input, write, read, output) => ({ input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: output });
const said = (id, amounts, content, more = {}) => `${JSON.stringify({ type: 'assistant', requestId: `req-${id}`, message: { id, model: 'claude', usage: amounts, content }, ...more })}\n`;
const tool = (id, name = 'mcp__mobile-runner__device_observe') => ({ type: 'tool_use', id, name, input: {} });
const answer = id => `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'texto com \\"tool_use_id\\":\\"falso\\"' }] } })}\n`;

async function scene(t) {
  const root = await fixture(t), configDir = path.join(root, 'claude'), home = path.join(configDir, 'projects', 'app'), session = path.join(root, 'sessao');
  await mkdir(path.join(home, TALK, 'subagents'), { recursive: true }); await mkdir(session);
  const heard = [];
  const create = () => createSessionUsage({ files, homeDir: configDir, requestsOf: createTranscripts(), rootOf: async () => session, onCall: id => heard.push(id) });
  const service = create();
  return { home, heard, create, service, talk: path.join(home, `${TALK}.jsonl`), called: (call, action = 'Ver a tela') => service.record({ sessionId: 's', action, call, conversation: TALK, configDir: '' }), read: () => service.usage('s') };
}

test('gasto real: cada pedido uma vez, mesmo escrito em várias linhas, em tempo real e com o agente aberto por ele', async t => {
  const { talk, home, called, read, heard } = await scene(t);
  assert.equal((await read()).requests, 0, 'sem agente, nada a mostrar');
  await writeFile(talk, said('m0', usage(5, 0, 0, 5), [tool('b', 'Bash')]) + said('m1', usage(2, 100, 1000, 30), [{ type: 'thinking' }]) + said('m1', usage(2, 100, 1000, 30), [tool('t1')]));
  await called('t1');
  assert.deepEqual(heard, ['s']);
  let now = await read();
  assert.deepEqual([now.requests, now.sent, now.cached, now.written, now.unknown], [1, 102, 1000, 30, 0]);
  const reply = said('m2', usage(3, 50, 1100, 40), [{ type: 'text', text: 'pronto' }], { attributionSkill: 'runner-copiloto:validar' });
  await appendFile(talk, answer('t1') + reply.slice(0, 40));
  assert.equal((await read()).requests, 1, 'linha pela metade espera o resto');
  await appendFile(talk, reply.slice(40) + said('m3', usage(1, 1, 1200, 9), [tool('b2', 'Bash')]));
  now = await read();
  assert.deepEqual([now.requests, now.sent, now.cached, now.written], [2, 155, 2100, 70]);
  assert.deepEqual(now.skills.map(item => item.name), ['runner-copiloto:validar']);
  await writeFile(path.join(home, TALK, 'subagents', 'agent-1.jsonl'), said('m9', usage(7, 0, 0, 3), [tool('t9')]));
  await writeFile(path.join(home, TALK, 'subagents', 'agent-1.meta.json'), '{"agentType":"explorador"}');
  await called('t9');
  now = await read();
  assert.deepEqual(now.agents.map(item => [item.name, item.sent]), [['Conversa principal', 155], ['explorador', 7]]);
});

test('proxy: id repetido não junta pedidos diferentes, e pedido sem medida fica fora da soma e é dito', async t => {
  const { talk, called, read } = await scene(t);
  const same = (amounts, content) => said('fixo', amounts, content, { requestId: undefined });
  await writeFile(talk, same(usage(100, 0, 0, 5), [tool('t1')]) + answer('t1') + same(usage(150, 0, 0, 6), [tool('t2')]) + answer('t2') + said('z', {}, [tool('t3')]));
  for (const id of ['t1', 't2', 't3']) await called(id);
  const now = await read();
  assert.deepEqual([now.requests, now.sent, now.written, now.unmeasured, now.unknown], [2, 250, 11, 1, 0]);
});

test('conversa limpa ou retomada segue em outro registro; e o que já foi lido fica com a sessão quando o Claude apaga o dele', async t => {
  const { talk, home, called, read, create } = await scene(t);
  await writeFile(talk, said('m1', usage(1, 2, 3, 4), [tool('t1')]));
  await called('t1');
  await writeFile(path.join(home, `${NEXT}.jsonl`), said('m2', usage(10, 20, 30, 40), [tool('t2')]));
  await called('t2');
  const before = await read();
  assert.deepEqual([before.requests, before.sent, before.unknown], [2, 33, 0]);
  await rm(home, { recursive: true });
  assert.deepEqual(await create().usage('s'), before);
});

test('outro cliente, que não diz qual foi a chamada, aparece como não medido e nunca como zero gasto', async t => {
  const { service, read } = await scene(t);
  await service.record({ sessionId: 's', action: 'Ver a tela' });
  const now = await read();
  assert.deepEqual([now.requests, now.unknown], [0, 1]);
});
