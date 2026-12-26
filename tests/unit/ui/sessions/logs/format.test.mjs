import test from 'node:test';
import assert from 'node:assert/strict';
import { base64Info, beautifyCode, beautifyMarkup, formattedText, jsonParts, pairs, queryOf, shapeOf } from '../../../../../ui/src/features/sessions/logs/request/body/model/format.ts';

test('o tipo vem do Content-Type e, sem ele, do próprio conteúdo', () => {
  assert.equal(shapeOf('x', 'application/ld+json; charset=utf-8'), 'json');
  assert.equal(shapeOf('{"a":1}'), 'json');
  assert.equal(shapeOf('{não é json}'), 'text');
  assert.equal(shapeOf('<?xml version="1.0"?><a/>'), 'xml');
  assert.equal(shapeOf('<!DOCTYPE html><html></html>'), 'html');
  assert.equal(shapeOf('a=1&b=dois'), 'form');
  assert.equal(shapeOf('SGVsbG8sIGVzdGUgZSB1bSB0ZXh0byBjb2RpZmljYWRvIGVtIGJhc2U2NA=='), 'base64');
  assert.equal(shapeOf('uma frase comum'), 'text');
  assert.equal(shapeOf('x', 'text/css'), 'css');
  assert.equal(shapeOf('x', 'application/javascript'), 'js');
});

test('XML e HTML: uma tag por linha, texto curto fica na linha da tag, void do HTML não abre nível', () => {
  assert.equal(beautifyMarkup('<a><b>1</b><c x="2"/></a>', false), '<a>\n  <b>1</b>\n  <c x="2"/>\n</a>');
  assert.equal(beautifyMarkup('<div><img src="a.png"><p>oi</p></div>', true), '<div>\n  <img src="a.png">\n  <p>oi</p>\n</div>');
});

test('JavaScript e CSS minificados: instruções em linhas, blocos indentados, texto entre aspas intacto', () => {
  assert.equal(beautifyCode('function a(){var b="x;{";return b}function c(){}', false), 'function a() {\n  var b="x;{";\n  return b\n}\nfunction c(){}');
  assert.equal(beautifyCode('a{color:red;margin:0}b{background:url(a;b.png)}', true), 'a {\n  color:red;\n  margin:0\n}\nb {\n  background:url(a;b.png)\n}');
  assert.equal(formattedText('a {\n  color: red;\n}\n', 'css'), 'a {\n  color: red;\n}\n', 'código que já é legível não é refeito');
});

test('query string e formulário viram pares decodificados', () => {
  assert.deepEqual(pairs('a=1&nome=Jo%C3%A3o+Silva&vazio='), [['a', '1'], ['nome', 'João Silva'], ['vazio', '']]);
  assert.deepEqual(queryOf('https://x.com/p?q=a%20b&z=1#topo'), [['q', 'a b'], ['z', '1']]);
  assert.deepEqual(queryOf('https://x.com/p'), []);
});

test('base64: tamanho decodificado e o texto, quando é texto', () => {
  assert.deepEqual(base64Info('SGVsbG8sIG11bmRv'), { bytes: 12, decoded: 'Hello, mundo' });
  assert.equal(base64Info('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMD').decoded, null);
});

test('o texto formatado é o que a cópia leva: JSON indentado, formulário em linhas, sem forma de texto devolve null', () => {
  assert.equal(formattedText('{"a":[1,2]}', 'json'), '{\n  "a": [\n    1,\n    2\n  ]\n}');
  assert.equal(formattedText('a=1&b=2', 'form'), 'a: 1\nb: 2');
  assert.equal(formattedText('qualquer', 'text'), null);
});

test('console com objetos virados texto: cada objeto sai como dado para a árvore, o resto como texto, sem travar em colchetes soltos', () => {
  assert.deepEqual(jsonParts('request https://api.exemplo.com/v1/auth {"method":"post","data":{"a":"{b}"}} {"map":{}} null'),
    ['request https://api.exemplo.com/v1/auth', { method: 'post', data: { a: '{b}' } }, { map: {} }, 'null']);
  assert.deepEqual(jsonParts('[rastreio] evento: {"name":"click"}'), ['[rastreio] evento:', { name: 'click' }]);
  assert.deepEqual(jsonParts('{"a":[1,2]}'), [{ a: [1, 2] }]);
  assert.equal(jsonParts('[grupo] native App.removeListener (#12)'), null);
  assert.equal(jsonParts('total 3 {não é json}'), null);
  const started = performance.now();
  jsonParts(`x ${'{ '.repeat(90000)}`); jsonParts(' {"a":'.repeat(30000)); jsonParts(' [1] '.repeat(30000));
  assert.ok(performance.now() - started < 100);
  assert.equal(jsonParts(' [1] '.repeat(30000)).filter(part => typeof part !== 'string').length, 50);
});
