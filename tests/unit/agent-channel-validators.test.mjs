import assert from 'node:assert/strict';
import test from 'node:test';
import { agentValidators, controlValidators, validators } from '../../electron/ipc-schemas.mjs';
import { evidencePayloads } from '../../src/contexts/observation/application/evidence.mjs';
import { agentChannels } from '../../src/contexts/agents/infrastructure/agent-socket.mjs';

const validatorOf = channel => agentValidators[channel] ?? validators[channel] ?? evidencePayloads[channel] ?? controlValidators[channel];

test('todo canal aberto ao agente tem validador: sem ele o core recusa qualquer chamada', () => {
  assert.deepEqual([...agentChannels].filter(channel => !validatorOf(channel)), []);
});

test('agents.profile aceita o que o MCP manda ao conectar e recusa o resto', () => {
  const valid = validatorOf('agents.profile');
  assert.equal(valid({ configDir: '/home/pessoa/.claude-trabalho' }), true);
  assert.equal(valid({ configDir: '' }), true);
  assert.equal(valid({ configDir: 1 }), false);
  assert.equal(valid({ configDir: '', outro: true }), false);
});
