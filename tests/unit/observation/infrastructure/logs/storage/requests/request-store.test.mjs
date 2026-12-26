import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fixture } from '../../../../../../support/core/helpers.mjs';
import { newEventId, eventId } from '../../../../../../../src/contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { saveRequest, readRequest, exportBody } from '../../../../../../../src/contexts/observation/infrastructure/logs/storage/requests/request-store.mjs';
import { FORMAT_LIMIT } from '../../../../../../../src/contexts/observation/infrastructure/logs/storage/requests/request-store.constants.mjs';

const record = { method: 'POST', url: 'https://api.exemplo.com/a?token=SEGREDO', status: 200, durationMs: 12,
  requestHeaders: { Authorization: 'Bearer SEGREDO', 'Content-Type': 'application/json' }, responseHeaders: { 'content-type': 'application/json' } };

test('a requisição fica completa e sem máscara; o JSON é formatado ao abrir', async t => {
  const root = await fixture(t), id = newEventId();
  await saveRequest(root, id, record, { requestBody: Buffer.from('{"senha":"123"}'), responseBody: Buffer.from('{"a":[1,2]}') });
  const detail = await readRequest(root, id);
  assert.equal(detail.url, record.url);
  assert.equal(detail.requestHeaders.Authorization, 'Bearer SEGREDO');
  assert.equal(detail.request.kind, 'json'); assert.equal(detail.request.text, '{\n  "senha": "123"\n}');
  assert.equal(detail.response.text, '{\n  "a": [\n    1,\n    2\n  ]\n}');
});

test('JSON acima do limite volta como chegou, sem indentar', async t => {
  const root = await fixture(t), id = newEventId();
  const big = `[${'1,'.repeat(FORMAT_LIMIT)}1]`;
  await saveRequest(root, id, record, { responseBody: Buffer.from(big) });
  assert.equal((await readRequest(root, id)).response.text, big);
});

test('corpo binário vem só por tipo, tamanho e arquivo; salvar copia o arquivo', async t => {
  const root = await fixture(t), id = newEventId();
  const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]);
  await saveRequest(root, id, { ...record, responseHeaders: { 'content-type': 'image/png' } }, { responseBody: image });
  const detail = await readRequest(root, id);
  assert.equal(detail.request.kind, 'empty');
  assert.equal(detail.response.kind, 'binary'); assert.equal(detail.response.size, image.length); assert.equal(detail.response.text, undefined);
  const copy = path.join(root, 'copia.png');
  await exportBody(root, id, 'response', copy);
  assert.deepEqual(await readFile(copy), image);
});

test('ids inválidos e requisição desconhecida não saem da pasta da sessão', async t => {
  const root = await fixture(t);
  await assert.rejects(readRequest(root, '../../etc/passwd'), { code: 'LOG_QUERY_INVALID' });
  assert.equal(await readRequest(root, newEventId()), null);
});

test('ids de evento são ordenados no tempo e o legado deriva do horário', () => {
  const a = newEventId(1000), b = newEventId(2000);
  assert.ok(b > a);
  assert.equal(eventId({ id: a, ts: '2026-01-01T00:00:00Z' }), a);
  assert.match(eventId({ ts: '2026-01-01T00:00:00Z' }), /^[0-9a-z]{9}-0$/);
});

test('detalhe de resposta de 5 MB abre em menos de 300 ms', async t => {
  const root = await fixture(t), id = newEventId();
  const items = Array.from({ length: 115000 }, (_, index) => ({ id: index, nome: `item ${index}`, ativo: index % 2 === 0 }));
  const body = Buffer.from(JSON.stringify({ items }));
  assert.ok(body.length > 4.5 * 1024 * 1024, `corpo de ${body.length} bytes`);
  await saveRequest(root, id, record, { responseBody: body });
  const started = performance.now();
  const detail = await readRequest(root, id);
  const elapsed = performance.now() - started;
  assert.equal(detail.response.size, body.length);
  console.log(`detalhe de ${(body.length / 1048576).toFixed(1)} MB: ${elapsed.toFixed(0)} ms`);
  assert.ok(elapsed < 300, `${elapsed} ms`);
});

test('resposta que anuncia conteúdo e chega sem corpo é "não disponível", não vazia', async t => {
  const root = await fixture(t), id = newEventId();
  await saveRequest(root, id, { ...record, responseHeaders: { 'content-type': 'image/x-icon', 'content-length': '306419' } }, {});
  const detail = await readRequest(root, id);
  assert.equal(detail.response.kind, 'unavailable'); assert.equal(detail.response.announced, 306419);
  const vazia = newEventId();
  await saveRequest(root, vazia, { ...record, status: 204, responseHeaders: { 'content-length': '0' } }, {});
  assert.equal((await readRequest(root, vazia)).response.kind, 'empty');
});

test('tamanho que não se conhece não é gravado como zero', async t => {
  const root = await fixture(t), id = newEventId();
  await saveRequest(root, id, { ...record, durationMs: undefined, status: 302 }, {});
  const saved = JSON.parse(await readFile(path.join(root, 'requests', `${id}.json`), 'utf8'));
  assert.equal('requestSize' in saved, false);
  assert.equal('responseSize' in saved, false);
  assert.equal('durationMs' in saved, false);
});
