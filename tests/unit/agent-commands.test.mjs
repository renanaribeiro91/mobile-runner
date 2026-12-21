import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../ui/src/features/agents/agent-commands.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });

test('uso agora: só diz se o agente está usando o Runner', () => {
  assert.equal(exports.activityText(0), '');
  assert.equal(exports.activityText(2), 'Em uso pelo agente agora');
});
