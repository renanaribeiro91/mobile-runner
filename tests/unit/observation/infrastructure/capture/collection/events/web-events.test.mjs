import test from 'node:test';
import assert from 'node:assert/strict';
import { observedLog, cleanUrl, requestRecord, bodyBuffer } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';

test('a linha da requisição é o resumo: método, status, caminho com query e duração, sem máscara', () => {
  const log = observedLog({ kind: 'http', method: 'GET', url: 'https://api.exemplo.com/v1/itens?token=SEGREDO#x', status: 200, durationMs: 41.6 });
  assert.deepEqual(log, { channel: 'http', severity: 'info', message: 'GET 200 /v1/itens?token=SEGREDO · 42 ms', detail: { method: 'GET', host: 'api.exemplo.com', status: 200 } });
});

test('a linha da requisição leva servidor e tamanho: o transferido, ou o do corpo quando o transporte não informa', () => {
  const base = { kind: 'http', method: 'GET', url: 'https://api.exemplo.com:8443/v1/itens', status: 200 };
  assert.deepEqual(observedLog({ ...base, size: 2048 }).detail, { method: 'GET', host: 'api.exemplo.com:8443', status: 200, size: 2048 });
  assert.equal(observedLog({ ...base, responseBody: { body: 'eyJhIjoxfQ==', base64Encoded: true } }).detail.size, 7);
  assert.equal('size' in observedLog(base).detail, false);
});

test('navegação vira uma linha do Runner com endereço sem query nem credenciais', () => {
  const log = observedLog({ kind: 'navigation', url: 'http://u:p@localhost:4200/home?token=SEGREDO#x' });
  assert.deepEqual(log, { channel: 'runner', severity: 'info', code: 'APP_NAVIGATED', message: 'O app abriu localhost:4200/home', detail: { url: 'http://localhost:4200/home' } });
  assert.equal(observedLog({ kind: 'navigation', url: 'about:blank' }), null);
});

test('erro de servidor e falha de rede são erros; 4xx é aviso', () => {
  assert.equal(observedLog({ kind: 'http', method: 'POST', url: 'http://localhost:4200/a', status: 503 }).severity, 'error');
  assert.equal(observedLog({ kind: 'http', method: 'POST', url: 'http://localhost:4200/a', status: 404 }).severity, 'warn');
  const failed = observedLog({ kind: 'http', method: 'TRACE', url: 'http://localhost:4200/a', failed: true });
  assert.deepEqual(failed, { channel: 'http', severity: 'error', message: 'OTHER falhou /a', detail: { method: 'OTHER', host: 'localhost:4200', failed: true } });
});

test('o registro guarda a requisição completa, sem máscara', () => {
  const record = requestRecord({ kind: 'http', method: 'POST', url: 'https://u:p@api.exemplo.com/a?token=SEGREDO', status: 201, durationMs: 12,
    requestHeaders: { Authorization: 'Bearer SEGREDO', Cookie: 'sid=1' }, responseHeaders: { 'Set-Cookie': 'sid=2' }, mimeType: 'application/json' });
  assert.equal(record.url, 'https://u:p@api.exemplo.com/a?token=SEGREDO');
  assert.equal(record.requestHeaders.Authorization, 'Bearer SEGREDO');
  assert.equal(record.responseHeaders['Set-Cookie'], 'sid=2');
  assert.equal(bodyBuffer({ body: 'eyJhIjoxfQ==', base64Encoded: true }).toString(), '{"a":1}');
  assert.equal(bodyBuffer({ body: '', base64Encoded: false }), undefined);
  assert.deepEqual(requestRecord({ kind: 'http', url: 'http://a/b', initiator: [{ function: 'load', url: 'http://a/m.js', line: 5, column: 3 }] }).initiator, [{ function: 'load', url: 'http://a/m.js', line: 5, column: 3 }]);
});

test('console e exceção viram linhas do app; evento desconhecido ou endereço não web é ignorado', () => {
  assert.deepEqual(observedLog({ kind: 'console', level: 'warning', text: 'cuidado' }), { channel: 'console', severity: 'warn', message: 'cuidado' });
  assert.equal(observedLog({ kind: 'exception', text: 'Uncaught Error' }).severity, 'error');
  assert.equal(observedLog({ kind: 'console', level: 'log', text: '' }), null);
  assert.equal(observedLog({ kind: 'cookie', text: 'a=b' }), null);
  assert.equal(observedLog({ kind: 'http', method: 'GET', url: 'data:text/plain,x' }), null);
  assert.equal(cleanUrl('nao é url'), null);
});

test('duração desconhecida não aparece na linha nem vira zero no registro', () => {
  const event = { kind: 'http', method: 'GET', url: 'https://api.exemplo.com/v1/itens', status: 200 };
  assert.equal(observedLog(event).message, 'GET 200 /v1/itens');
  assert.equal(requestRecord(event).durationMs, undefined);
});

test('as portas do próprio Runner na rota (observe, agente) não aparecem como requisição do app', () => {
  for (const url of ['http://127.0.0.1:14200/__runner/observe', 'http://127.0.0.1:14200/__runner/agent/script.js']) assert.equal(observedLog({ kind: 'http', method: 'POST', url, status: 204 }), null);
  assert.equal(observedLog({ kind: 'http', method: 'GET', url: 'http://127.0.0.1:14200/assets/a.png', status: 200 }).channel, 'http');
});
