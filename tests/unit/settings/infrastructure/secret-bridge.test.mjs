import test from 'node:test';
import assert from 'node:assert/strict';
import { createSecretBridge } from '../../../../src/contexts/settings/infrastructure/secrets/secret-bridge.mjs';
import { handleCoreSecrets } from '../../../../electron/core/core-secrets.mjs';

test('correlaciona resposta interna sem enviar valores ao renderer', async () => {
  const sent = [];
  const bridge = createSecretBridge({ postMessage: message => sent.push(message) }, { timeoutMs: 100 });
  const request = bridge.get('example.app/dev', 'TOKEN');
  assert.deepEqual(sent[0].payload, { scope: 'example.app/dev', key: 'TOKEN' });
  assert(!JSON.stringify(sent).includes('SENTINEL'));
  assert.equal(bridge.receive({ channel: 'secrets.result', id: sent[0].id, ok: true, value: 'SENTINEL' }), true);
  assert.equal(await request, 'SENTINEL');
  assert.equal(bridge.receive({ channel: 'other' }), false);
});

test('main responde solicitação interna apenas ao core, sem evento ao renderer', async () => {
  const replies = [], events = [];
  const message = { id: 'id', channel: 'secrets.resolve', payload: { scope: 'example.app/dev', key: 'TOKEN' } };
  const handled = handleCoreSecrets(message, { secrets: { get: async () => 'SENTINEL-1234567890' }, core: { postMessage: value => replies.push(value) } });
  if (!handled) events.push(message);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replies[0].value, 'SENTINEL-1234567890'); assert.deepEqual(events, []);
  assert(!JSON.stringify(message).includes('SENTINEL-1234567890'));
});

test('falha fechada quando o main não responde', async () => {
  const bridge = createSecretBridge({ postMessage() {} }, { timeoutMs: 5 });
  await assert.rejects(bridge.get('example.app/dev', 'TOKEN'), { code: 'CORE_TIMEOUT' });
});

test('gravação interna retorna somente confirmação, sem ecoar segredo', async () => {
  const replies = [];
  const message = { id: 'id', channel: 'secrets.store', payload: { scope: 'registry/default', key: 'TOKEN', value: 'SENTINEL-1234567890' } };
  let saved;
  assert.equal(handleCoreSecrets(message, { secrets: { set: async (...args) => { saved = args; } }, core: { postMessage: value => replies.push(value) } }), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(saved, ['registry/default', 'TOKEN', 'SENTINEL-1234567890']);
  assert.equal(replies[0].ok, true);
  assert(!JSON.stringify(replies).includes('SENTINEL'));
});
