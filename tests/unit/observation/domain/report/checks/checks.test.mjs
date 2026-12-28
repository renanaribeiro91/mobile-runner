import test from 'node:test';
import assert from 'node:assert/strict';
import { checksLines, checksOf, checksTable, resultText } from '../../../../../../src/contexts/observation/domain/report/checks/checks.mjs';

const check = (name, ok, extra = {}) => ({ name, expected: 'Início', got: 'Igual ao esperado', ...(ok === undefined ? {} : { ok }), ms: 1200, ...extra });

test('sem nada conferido não há resultado; o que faltou nunca vira aprovado', () => {
  assert.equal(checksOf([]), null);
  assert.equal(resultText(checksOf([check('Entrar', true)])), 'Aprovado: 1 de 1 passo conferido com sucesso');
  assert.equal(resultText(checksOf([check('Entrar', true)], ['Sair'])), 'Incompleto: 1 de 2 passos conferidos com sucesso');
  assert.equal(checksOf([check('Entrar', undefined)]).result, 'incomplete');
});

test('um passo refeito vale como terminou; um que falhou reprova', () => {
  const again = checksOf([check('Entrar', false), check('Pagar', true), check('Entrar', true)], ['Pagar']);
  assert.deepEqual([again.result, again.total, again.rows.map(row => row.name)], ['approved', 2, ['Entrar', 'Pagar']]);
  assert.equal(checksOf([check('Entrar', true), check('Pagar', false)], ['Sair']).result, 'failed');
});

test('a tabela e o texto trazem esperado, obtido, tempo e prova, sem dado pessoal', () => {
  const checks = checksOf([check('Entrar', false, { got: 'apareceu "a|b ana@exemplo.com"', proof: 'capturas/a.png' })], ['Sair']);
  assert.equal(checksTable(checks)[2], '| Entrar | Reprovado | Início | apareceu "a\\|b •••" | 1,2 s | [print](capturas/a.png) |');
  assert.deepEqual(checksLines(checks), ['- Entrar: reprovado. Esperado: Início. Obtido: apareceu "a|b •••" (capturas/a.png)', '- Sair: não verificado']);
});
