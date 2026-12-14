import test from 'node:test';
import assert from 'node:assert/strict';
import { curlCommand, shellQuote } from '../../ui/src/features/sessions/curl.ts';

const base = { method: 'GET', url: 'https://api.exemplo.com/itens?a=1&b=2', requestHeaders: {}, request: { kind: 'empty', size: 0 } };

test('GET sem corpo: só a URL e os cabeçalhos, sem -X', () => {
  assert.equal(curlCommand({ ...base, requestHeaders: { Accept: 'application/json' } }), "curl 'https://api.exemplo.com/itens?a=1&b=2' \\\n  -H 'Accept: application/json'");
  assert.equal(curlCommand(base), "curl 'https://api.exemplo.com/itens?a=1&b=2'");
});

test('POST com JSON: corpo em --data-raw e sem -X; PUT e DELETE levam -X', () => {
  const body = '{"nome":"Ana"}';
  const post = curlCommand({ ...base, method: 'POST', requestHeaders: { 'Content-Type': 'application/json' }, request: { kind: 'json', size: body.length, text: body } });
  assert.equal(post, "curl 'https://api.exemplo.com/itens?a=1&b=2' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{\"nome\":\"Ana\"}'");
  assert.match(curlCommand({ ...base, method: 'PUT', request: { kind: 'text', size: 1, text: 'x' } }), /-X 'PUT'.*--data-raw 'x'/s);
  assert.match(curlCommand({ ...base, method: 'DELETE' }), /-X 'DELETE'/);
  assert.doesNotMatch(curlCommand({ ...base, method: 'POST' }), /--data-raw/);
});

test('aspas simples viram \'\\\'\' em cabeçalhos e corpo', () => {
  assert.equal(shellQuote("it's"), "'it'\\''s'");
  const out = curlCommand({ ...base, requestHeaders: { 'X-Nome': "d'Ávila" }, method: 'POST', request: { kind: 'text', size: 5, text: "a'b" } });
  assert.match(out, /-H 'X-Nome: d'\\''Ávila'/);
  assert.match(out, /--data-raw 'a'\\''b'/);
});

test('corpo com quebra de linha e unicode segue literal; controle vira $\'…\'', () => {
  assert.equal(shellQuote('linha 1\nlinha 2 ação ✓'), "'linha 1\nlinha 2 ação ✓'");
  assert.equal(shellQuote('a\r\nb\u0001'), "$'a\\r\\nb\\x01'");
});

test('corpo binário não é inventado: sai a nota', () => {
  const out = curlCommand({ ...base, method: 'POST', request: { kind: 'binary', size: 2048 } });
  assert.match(out, /# O corpo enviado é binário \(2048 bytes\)/);
  assert.doesNotMatch(out, /--data-raw/);
});
