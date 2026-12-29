import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../../../ui/src/features/agents/connection/model/agent-commands.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const { controlAbout, permissionLabel, permissionStates, platformControl } = exports;
const plain = value => ({ ...value });

test('a permissão tem os mesmos dois estados em toda plataforma', () => {
  assert.deepEqual(plain(permissionLabel(true)), { text: 'Permitido', tone: 'ok' });
  assert.deepEqual(plain(permissionLabel(false)), { text: 'Só leitura' });
  for (const platform of ['web', 'android', 'ios']) {
    assert.equal(controlAbout(true, platform), `${permissionStates.allowed.text} ${platformControl[platform].text}`);
    assert.equal(controlAbout(false, platform), `${permissionStates.denied.text} ${platformControl[platform].text}`);
  }
});

test('o automatizador só existe no iPhone e no Simulador, e a pessoa não cuida dele', () => {
  for (const platform of ['web', 'android']) assert.match(platformControl[platform].text, /não há automatizador/);
  assert.match(platformControl.ios.text, /Ele só abre com esta permissão ligada\. A tela e o seu toque não dependem dele/);
  assert.match(permissionStates.denied.text, /Você continua usando tudo normalmente/);
});
