import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../ui/src/features/agents/agent-commands.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { controlLabel, controlAbout, controlProblem } = exports;

test('a chave da sessão: cada estado do core vira o selo do EXPERIENCE', () => {
  assert.deepEqual({ ...controlLabel({ enabled: false, declined: false, state: 'idle' }) }, { text: 'Automático' });
  assert.deepEqual({ ...controlLabel({ enabled: false, declined: true, state: 'idle' }) }, { text: 'Desligado', tone: 'warn' });
  assert.deepEqual({ ...controlLabel({ enabled: true, declined: false, state: 'idle' }) }, { text: 'Preparando…' });
  assert.deepEqual({ ...controlLabel({ enabled: true, declined: false, state: 'ready' }) }, { text: 'Ligado', tone: 'ok' });
  assert.deepEqual({ ...controlLabel({ enabled: true, declined: false, state: 'failed', reason: 'o agente está abrindo. Tente de novo.' }) }, { text: 'Indisponível', tone: 'warn' });
});

test('selo da chave: no máximo duas palavras, a explicação fica no texto', () => {
  for (const state of [null, { enabled: false, declined: false, state: 'idle' }, { enabled: false, declined: true, state: 'idle' }, { enabled: true, declined: false, state: 'idle' }, { enabled: true, declined: false, state: 'ready' }, { enabled: true, declined: false, state: 'failed', reason: 'o agente está abrindo. Tente de novo.' }]) assert.ok(controlLabel(state).text.split(' ').length <= 2, controlLabel(state).text);
  assert.match(controlProblem({ enabled: true, declined: false, state: 'failed', reason: 'o agente está abrindo. Tente de novo.' }), /não está disponível agora: o agente está abrindo\./);
});

test('o texto da chave diz o estado atual e a linha da plataforma, a mesma da aba; indisponível acrescenta o motivo', () => {
  const { controlStates, platformControl } = exports;
  for (const platform of ['android', 'ios']) {
    assert.equal(controlAbout({ enabled: false, declined: false, state: 'idle' }, platform), `${controlStates.auto.text} ${platformControl[platform].text}`);
    assert.equal(controlAbout({ enabled: false, declined: true, state: 'idle' }, platform), `${controlStates.off.text} ${platformControl[platform].text}`);
    assert.equal(controlAbout({ enabled: true, declined: false, state: 'ready' }, platform), `${controlStates.on.text} ${platformControl[platform].text}`);
  }
  assert.equal(controlStates.auto.text, 'Liga na primeira vez que o agente olhar ou mexer na tela.');
  assert.match(platformControl.android.text, /seu toque pela sessão funciona sempre/);
  assert.doesNotMatch(platformControl.ios.text, /funciona sempre|Desligado/);
  assert.match(platformControl.ios.text, /Sem ele, a tela da sessão fica só para ver: toque no próprio aparelho ou na janela do Simulador/);
  assert.match(platformControl.web.text, /Não precisa de automatizador nem de chave/);
  assert.match(platformControl.android.text, /Não instala nenhum app no aparelho/);
  assert.match(platformControl.ios.text, /Precisa do automatizador/);
});
