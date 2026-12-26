import test from 'node:test';
import assert from 'node:assert/strict';
import { failureMessage } from '../../../../../src/contexts/sessions/domain/end/failure-message.mjs';

test('falhas comuns dizem o que fazer; detalhes estranhos não entram na frase', () => {
  assert.match(failureMessage({ code: 'NODE_RUNTIME_MISSING', details: { version: '26' } }), /Node que o projeto usa \(26\).*Instale o Node/);
  assert.match(failureMessage({ code: 'PREFLIGHT_STALE', details: { changed: ['file:.env.local'] } }), /arquivo local \.env\.local/);
  assert.doesNotMatch(failureMessage({ code: 'NODE_RUNTIME_MISSING', details: { version: '<script>x</script>' } }), /script/);
  assert.match(failureMessage({ code: 'ALGO_NOVO' }), /^A sessão parou\. Veja as linhas anteriores/);
});

test('servidor que morre sem dizer o motivo não manda procurar uma linha que não existe', () => {
  assert.match(failureMessage({ code: 'MFE_START_FAILED', details: { exitCode: 1, explained: true } }), /código 1.*A última linha do log mostra o motivo/);
  assert.doesNotMatch(failureMessage({ code: 'MFE_START_FAILED', details: { exitCode: 1 } }), /última linha/);
});
