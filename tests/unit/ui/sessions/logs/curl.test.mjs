import test from 'node:test';
import assert from 'node:assert/strict';
import { curlCommand, curlWindows, fetchCode, shellQuote } from '../../../../../ui/src/features/sessions/logs/request/curl/model/curl.ts';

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

test('cURL do Windows: aspas duplas, aspa escapada, % protegido e continuação com ^', () => {
  const detail = { method: 'POST', url: 'https://api.exemplo.com/p?x=1&y=100%', requestHeaders: { 'X-Nome': "d'Ávila" }, request: { kind: 'json', size: 9, text: '{"a":"b"}' } };
  assert.equal(curlWindows(detail), 'curl "https://api.exemplo.com/p?x=1&y=100"^%"" ^\n  -H "X-Nome: d\'Ávila" ^\n  --data-raw "{\\"a\\":\\"b\\"}"');
  assert.equal(curlWindows({ ...detail, method: 'DELETE', request: { kind: 'empty', size: 0 }, requestHeaders: {} }), 'curl "https://api.exemplo.com/p?x=1&y=100"^%"" ^\n  -X "DELETE"');
});

test('fetch: URL, cabeçalhos, corpo e método como JavaScript que roda no console', () => {
  const code = fetchCode({ method: 'put', url: 'https://api.exemplo.com/p', requestHeaders: { A: '1' }, request: { kind: 'json', size: 2, text: '{}' } });
  assert.equal(code, 'fetch("https://api.exemplo.com/p", {\n  "headers": {\n    "A": "1"\n  },\n  "body": "{}",\n  "method": "PUT"\n});');
  assert.equal(fetchCode({ method: 'GET', url: 'https://a.b/', requestHeaders: {}, request: { kind: 'empty', size: 0 } }), 'fetch("https://a.b/", {\n  "headers": {},\n  "method": "GET"\n});');
});
