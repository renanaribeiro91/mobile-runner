import test from 'node:test';
import assert from 'node:assert/strict';
import { namedNodes } from '../../../../../src/contexts/devices/domain/screen/tree/sources/named-nodes.mjs';
import { hasWords } from '../../../../../src/shared/text/plain/has-words.mjs';

test('o que foi pedido só vale em palavras inteiras, e a negação diz o contrário', () => {
  for (const [text, asked] of [['Apagar conta', 'Pagar'], ['Simular', 'Sim'], ['Reprovado', 'aprovado'], ['Não aprovado', 'aprovado'], ['R$ 180,00', '80,00']]) assert.equal(hasWords(text, asked), false, `${asked} em ${text}`);
  for (const [text, asked] of [['Pagar agora', 'pagar'], ['Atenção! Senha inválida', 'Atenção!'], ['Total: R$ 80,00.', 'R$ 80,00'], ['Situação: aprovado', 'APROVADO'], ['Reprovado, depois aprovado', 'aprovado']]) assert.equal(hasWords(text, asked), true, `${asked} em ${text}`);
});

test('um toque pedido nunca vai para um botão que só contém um pedaço do nome', () => {
  const button = name => ({ ref: 'e1', role: 'button', name, actions: ['tap'], rect: { x: 0, y: 0, w: 10, h: 10 } });
  assert.deepEqual(namedNodes([button('Apagar conta')], 'Pagar'), []);
  assert.deepEqual(namedNodes([button('Não cancelar')], 'Cancelar'), []);
  assert.equal(namedNodes([button('Pagar agora')], 'Pagar').length, 1);
});
