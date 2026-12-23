import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../ui/src/features/agents/agent-commands.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { automatorLabel, controlAbout, controlProblem, permissionLabel, permissionStates, platformControl } = exports;
const plain = value => ({ ...value });

test('a permissão tem os mesmos dois estados em toda plataforma', () => {
  assert.deepEqual(plain(permissionLabel(true)), { text: 'Permitido', tone: 'ok' });
  assert.deepEqual(plain(permissionLabel(false)), { text: 'Só leitura' });
  for (const platform of ['web', 'android', 'ios']) {
    assert.equal(controlAbout({ allowed: true, automator: false, state: 'idle' }, platform), `${permissionStates.allowed.text} ${platformControl[platform].text}`);
    assert.equal(controlAbout({ allowed: false, automator: false, state: 'idle' }, platform), `${permissionStates.denied.text} ${platformControl[platform].text}`);
  }
});

test('o automatizador só existe no iPhone e no Simulador, e nada além de tocar depende dele', () => {
  for (const platform of ['web', 'android']) assert.match(platformControl[platform].text, /não há automatizador/);
  assert.match(platformControl.ios.text, /Só aqui existe o automatizador/);
  assert.match(platformControl.ios.text, /Rodar o app, ver a tela, logs, rede e Espelhamento não precisam dele/);
});

test('o selo do automatizador diz o estado de verdade, e o motivo só aparece quando ele falha', () => {
  const at = (state, automator = true, reason) => ({ allowed: true, automator, state, reason });
  assert.equal(automatorLabel(at('preparing')).text, 'Abrindo…');
  assert.deepEqual(plain(automatorLabel(at('ready'))), { text: 'Aberto', tone: 'ok' });
  assert.deepEqual(plain(automatorLabel(at('failed'))), { text: 'Indisponível', tone: 'warn' });
  assert.equal(controlProblem(at('ready')), '');
  assert.match(controlProblem(at('failed', true, 'o iPhone está bloqueado. Tente de novo.')), /não está disponível agora: o iPhone está bloqueado\.$/);
});
