import test from 'node:test';
import assert from 'node:assert/strict';
import { createDiagnosticLineReader, buildDiagnostics } from '../../../../../src/shared/text/diagnostics/build-diagnostics.mjs';

test('frames across chunks and UTF-8 byte boundaries before redaction', () => {
  const reader = createDiagnosticLineReader();
  const source = Buffer.from('Error: segredo=CHAVE_⚡FIM\r\nWarning: teste\n');
  const split = source.indexOf(Buffer.from('⚡')) + 1;
  assert.deepEqual(reader.push(source.subarray(0, split)), []);
  const lines = reader.push(source.subarray(split));
  assert.deepEqual(lines, ['Error: segredo=CHAVE_⚡FIM', '', 'Warning: teste']);
  const diagnostic = buildDiagnostics(lines[0], ['CHAVE_⚡FIM']);
  assert.deepEqual(diagnostic.lines, [{ severity: 'error', message: 'Error: segredo=[redigido]' }]);
  assert.equal(reader.finish(), null);
});

test('suppresses overlong lines instead of exposing a partial diagnostic', () => {
  const reader = createDiagnosticLineReader(32);
  assert.deepEqual(reader.push(Buffer.from('Error: ' + 'x'.repeat(50))), []);
  assert.deepEqual(reader.push(Buffer.from('\nWarning: seguro\n')), ['Warning: seguro']);
  assert.equal(reader.finish(), null);
  assert.deepEqual(reader.push(Buffer.from('Error: sem newline')), []);
  assert.equal(reader.finish(), 'Error: sem newline');
});

test('tarefas Gradle comuns são progresso, linha a linha; só a tarefa que falhou e a causa viram erro', () => {
  const { lines } = buildDiagnostics(['> Task :app:processDebugManifest', '> Task :app:compileDebugJavaWithJavac FAILED',
    '> Could not resolve com.example:lib:1.0.', 'BUILD SUCCESSFUL in 30s'].join('\n'));
  assert.deepEqual(lines.map(line => line.severity), ['info', 'error', 'error', 'info']);
});

test('cabeçalho de script do npm não é erro', () => {
  const { lines } = buildDiagnostics('> app@1.0.0 start\n> ng serve --host 0.0.0.0\n> Failed to apply plugin x\n');
  assert.deepEqual(lines.map(line => line.severity), ['info', 'info', 'error']);
});

test('variáveis públicas do Runner não são tratadas como segredo nos logs', async () => {
  const { redactableValues } = await import('../../../../../src/shared/text/diagnostics/build-diagnostics.mjs');
  assert.deepEqual(redactableValues({ API_TOKEN: 'abc12345', MR_PLATFORM: 'android', CI_BUILD_ID: 'id-123456', SHORT: 'abc' }), ['abc12345']);
  assert.deepEqual(redactableValues({ MFE_CHECKOUT_URL: 'http://127.0.0.1:4202/remoteEntry.js', API_TOKEN: 'abc12345' }), ['abc12345']);
  assert.deepEqual(redactableValues({ HOST: '0.0.0.0', PORT: '14200', BIND: 'localhost', API_TOKEN: 'abc12345' }), ['abc12345']);
});

test('erros e avisos de scripts de projeto em português aparecem no log', () => {
  const { lines } = buildDiagnostics('[runner] ERRO: segredo ausente: X\n[runner] AVISO: algo\nsaída comum\n');
  assert.deepEqual(lines.map(line => line.severity), ['error', 'warn', 'info']);
});

test('a linha ❌ com que um script de projeto explica a própria saída aparece no log como erro', () => {
  const { lines } = buildDiagnostics('  ❌  Arquivo app-values.local.yml não encontrado\n  ✅  pronto\n');
  assert.deepEqual(lines.map(line => [line.severity, line.message]), [['error', '  ❌  Arquivo app-values.local.yml não encontrado'], ['info', '  ✅  pronto']]);
});

test('"command not found" de um script que morre na hora vira linha de erro no log, para a falha ter causa', () => {
  for (const line of ['sh: ng: command not found', '/bin/sh: ng: not found', 'Error: Cannot find module "dotenv"', 'cp: x: No such file or directory', 'Port 4200 is already in use', 'Error: listen EADDRINUSE: address already in use ::1:4200']) {
    assert.equal(buildDiagnostics(line, []).lines[0]?.severity, 'error', line);
  }
  assert.deepEqual(buildDiagnostics('Compilando 12 arquivos', []).lines, [{ severity: 'info', message: 'Compilando 12 arquivos' }]);
});

test('valor entregue com várias linhas também é escondido linha a linha, onde quer que cada linha apareça', async () => {
  const { redactableValues } = await import('../../../../../src/shared/text/diagnostics/build-diagnostics.mjs');
  const values = redactableValues({ CHAVE: 'LINHA_UM_SEGREDO\nLINHA_DOIS_SEGREDO', CURTA: 'abc' });
  assert.ok(values.includes('LINHA_UM_SEGREDO\nLINHA_DOIS_SEGREDO'));
  assert.equal(buildDiagnostics('veio LINHA_DOIS_SEGREDO sozinha', values).lines[0].message, 'veio [redigido] sozinha');
});
