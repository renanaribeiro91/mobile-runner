import test from 'node:test';
import assert from 'node:assert/strict';
import { createAgentControl } from '../../src/contexts/devices/application/agent-control.mjs';
import { agentChannels } from '../../src/contexts/agents/infrastructure/agent-socket.mjs';
import { agentValidators, controlValidators, validators } from '../../electron/ipc-schemas.mjs';

const setup = ({ idle = async () => {}, chosen } = {}) => {
  const warmed = [];
  const calls = [];
  const engaged = new Set();
  const control = createAgentControl({ engaged, chosen, release: id => { calls.push(['release', id]); }, idle: async id => { calls.push(['idle', id]); await idle(); }, drop: async id => { calls.push(['drop', id]); }, warm: id => warmed.push(id) });
  return { calls, engaged, control, warmed };
};

test('ligar de novo não muda nada: só a primeira chamada diz que ligou e prepara o controle', () => {
  const { control, engaged, warmed } = setup();
  assert.equal(control.engage('s1'), true);
  assert.equal(control.engage('s1'), false);
  assert.deepEqual([...engaged], ['s1']);
  assert.deepEqual(warmed, ['s1']);
});

test('a chave geral vale para as sessões já abertas, menos onde a pessoa escolheu na própria sessão', async () => {
  const picked = new Map([['ligada', true], ['desligada', false]]);
  const { control, engaged, warmed, calls } = setup({ chosen: id => picked.get(id) });
  control.engage('ligada');
  assert.deepEqual(control.applyToOpen(true, ['livre', 'ligada', 'desligada']), ['livre']);
  assert.deepEqual([...engaged], ['ligada', 'livre']);
  assert.deepEqual(warmed, ['ligada', 'livre']);
  assert.deepEqual(control.applyToOpen(true, ['livre', 'ligada', 'desligada']), [], 'repetir não prepara de novo');
  assert.deepEqual(control.applyToOpen(false, ['livre', 'ligada', 'desligada']), ['livre']);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...engaged], ['ligada']);
  assert.deepEqual(calls.filter(call => call[0] === 'drop'), [['drop', 'livre']], 'o automatizador sai do aparelho dessa sessão');
});

test('desligar solta o preparado, espera a operação em curso e encerra o controle', async () => {
  let finish;
  const running = new Promise(resolve => { finish = resolve; });
  const { calls, control, engaged } = setup({ idle: () => running });
  control.engage('s1');
  const off = control.disengage('s1');
  await Promise.resolve();
  assert.equal(engaged.has('s1'), false);
  assert.equal(calls.some(call => call[0] === 'drop'), false, 'com operação em curso o controle segue vivo');
  finish();
  await off;
  assert.deepEqual(calls.map(call => call[0]), ['release', 'idle', 'drop']);
});

test('ligado de novo antes de terminar a operação: o controle não é encerrado', async () => {
  let finish;
  const { calls, control } = setup({ idle: () => new Promise(resolve => { finish = resolve; }) });
  control.engage('s1');
  const off = control.disengage('s1');
  await Promise.resolve();
  control.engage('s1');
  finish();
  await off;
  assert.equal(calls.some(call => call[0] === 'drop'), false);
});

test('a chave da sessão é da pessoa: o agente não a alcança nem pelo socket nem pelos validadores que ele divide', () => {
  assert.equal(agentChannels.has('device.agentControl'), false);
  assert.equal('device.agentControl' in controlValidators, false);
  assert.equal('device.agentControl' in agentValidators, false);
  assert.equal(typeof validators['device.agentControl'], 'function');
});

test('desligar a chave com a tela da sessão aberta não derruba o controle: só o agente deixa de agir', async () => {
  const calls = [];
  const engaged = new Set();
  const control = createAgentControl({ engaged, release: () => {}, idle: async () => {}, drop: async id => { calls.push(['drop', id]); }, warm: () => {}, inUse: id => id === 's1' });
  control.engage('s1'); control.engage('s2');
  await control.disengage('s1'); await control.disengage('s2');
  assert.deepEqual(calls, [['drop', 's2']]);
  assert.equal(engaged.has('s1'), false);
});
