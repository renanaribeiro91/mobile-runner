import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeLogEvent } from '../../../../../src/shared/text/secrets/sanitize.mjs';
import { readFile } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

test('sanitiza os padrões de texto especificados sem descartar a mensagem', () => {
  const sentinel = 'SENTINEL-1234567890';
  for (const message of [
    `Authorization: Basic ${sentinel}`, `Bearer ${sentinel}`, `_authToken=${sentinel}`,
    `token=${sentinel}`, `access_token=${sentinel}`, `client_secret=${sentinel}`, `password="${sentinel}"`,
    `https://example.invalid/path?value=${sentinel}`, `-----BEGIN PRIVATE KEY-----\n${sentinel}\n-----END PRIVATE KEY-----`,
    `Cookie: session=${sentinel}`, `Set-Cookie: session=${sentinel}; HttpOnly`,
    `X-API-Key: ${sentinel}`, `Proxy-Authorization: Basic ${sentinel}`,
    `{"refresh_token":"${sentinel}"}`, `{"api_key": "${sentinel}"}`,
    `--password ${sentinel}`, `https://user:${sentinel}@example.invalid/path`,
    `https://example.invalid/path#access_token=${sentinel}`,
    `\u001b[31mtoken\u001b[0m=${sentinel}`,
  ]) {
    const result = sanitizeLogEvent({ channel: 'build', message });
    assert(!result.message.includes(sentinel), message); assert(result.message.includes('[redigido]')); assert.equal(result.channel, 'build');
  }
  assert.equal(sanitizeLogEvent({ message: 'compilação concluída' }).message, 'compilação concluída');
  assert.equal(sanitizeLogEvent({ message: { toString() { throw Error('unprintable'); } } }).message, '[redigido]');
});

test('o schema do evento de log aceita o evento atual e recusa campos fora do contrato', async () => {
  const ajv = new Ajv(); addFormats(ajv);
  const valid = ajv.compile(JSON.parse(await readFile('src/contracts/schemas/log-event.schema.json', 'utf8')));
  const event = { sessionId: 'test-1', channel: 'android', severity: 'info', message: 'pronto', ts: '2026-10-30T00:00:00Z' };
  assert(valid(event));
  assert(!valid({ ...event, extra: true }));
  assert(!valid({ ...event, channel: 'outro' }));
});
