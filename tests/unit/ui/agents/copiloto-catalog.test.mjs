import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../../../../ui/src/features/agents/copiloto/model/agent-catalog.ts', import.meta.url), 'utf8');
const exports = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const plugin = new URL('../../../../copiloto/', import.meta.url);
const names = path => readdirSync(new URL(path, plugin)).sort();

test('o catálogo da tela tem exatamente os agentes e as habilidades do plugin do Copiloto', () => {
  assert.deepEqual(Object.keys(exports.copilotoAgents).sort(), names('agents/').filter(file => file.endsWith('.md')).map(file => file.replace(/\.md$/, '')));
  assert.deepEqual(Object.keys(exports.copilotoSkills).sort(), names('skills/'));
});

test('cada entrada tem título e frase de produto, sem repetir a descrição de disparo', () => {
  for (const entry of [...Object.values(exports.copilotoAgents), ...Object.values(exports.copilotoSkills)]) {
    assert.ok(entry.title.length > 3 && entry.text.endsWith('.'), entry.title);
    assert.doesNotMatch(entry.text, /\b(MCP|skill|socket|WDA)\b/i);
  }
});
