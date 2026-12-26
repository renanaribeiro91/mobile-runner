import test from 'node:test';
import assert from 'node:assert/strict';
import { redactValues } from '../../../../../src/shared/text/secrets/sanitize.mjs';

test('valores conhecidos somem do texto, o mais longo primeiro, com caracteres de regex tratados como texto', () => {
  const values = ['abc.def(+)[x]', 'segredo-longo-123', 'segredo-longo'];
  assert.equal(redactValues('a abc.def(+)[x] b segredo-longo-123 c segredo-longo', values), 'a [redigido] b [redigido] c [redigido]');
  assert.equal(redactValues('abcXdef(+)[x] não é o valor', values), 'abcXdef(+)[x] não é o valor');
  assert.equal(redactValues('sem nada', []), 'sem nada');
  assert.equal(redactValues('linha 1\nlinha 2', ['linha 1\nlinha 2']), '[redigido]');
});

test('a mesma lista serve a milhares de linhas sem recompilar e continua valendo se ganhar valores', () => {
  const values = ['primeiro-valor'];
  assert.equal(redactValues('x primeiro-valor', values), 'x [redigido]');
  values.push('segundo-valor');
  assert.equal(redactValues('segundo-valor', values), '[redigido]');
});
