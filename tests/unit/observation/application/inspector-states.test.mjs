import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../../../src/contexts/observation/application/inspector.mjs';

const silent = { command: async () => { throw new Error('A página não respondeu.'); }, subscribe: () => () => {} };
const inspectorOver = via => createInspector({ hub: {}, linkOf: async () => ({ link: silent, via }), databasesOf: async () => undefined, openCopy: async () => { throw new Error('none'); } });
const code = promise => promise.then(() => 'ok', error => error.code);

// A page that should answer and does not is a failure the person retries; a reading the page never offers is a neutral state with its reason.
const cases = [
  ['web', 'dom', { sessionId: 's', selector: 'h1' }, 'INSPECTOR_FAILED'],
  ['cdp', 'dom', { sessionId: 's', selector: 'h1' }, 'INSPECTOR_FAILED'],
  ['agent', 'dom', { sessionId: 's', selector: 'h1' }, 'INSPECTOR_FAILED'],
  ['web', 'storage', { sessionId: 's', kind: 'local' }, 'INSPECTOR_FAILED'],
  ['cdp', 'storage', { sessionId: 's', kind: 'local' }, 'INSPECTOR_FAILED'],
  ['agent', 'storage', { sessionId: 's', kind: 'local' }, 'INSPECTOR_FAILED'],
  ['web', 'store', { sessionId: 's' }, 'INSPECTOR_FAILED'],
  ['cdp', 'performance', { sessionId: 's' }, 'INSPECTOR_FAILED'],
  ['web', 'performance', { sessionId: 's' }, 'INSPECTOR_FAILED'],
  ['agent', 'performance', { sessionId: 's' }, 'INSPECTOR_FAILED'],
  ['agent', 'sources', { sessionId: 's', action: 'scripts' }, 'INSPECTOR_UNAVAILABLE'],
  ['web', 'sources', { sessionId: 's', action: 'scripts' }, 'INSPECTOR_FAILED'],
  ['cdp', 'sources', { sessionId: 's', action: 'scripts' }, 'INSPECTOR_FAILED'],
];
for (const [via, method, payload, expected] of cases) {
  test(`${method} em ${via}: página muda é ${expected}`, async () => {
    assert.equal(await code(inspectorOver(via)[method](payload)), expected);
  });
}

test('o depurador que não ligou é ligado de novo no pedido seguinte', async () => {
  const sent = [];
  const link = { command: async method => { sent.push(method); if (sent.length === 1) throw new Error('A página não respondeu.'); return {}; }, subscribe: () => () => {} };
  const inspector = createInspector({ hub: {}, linkOf: async () => ({ link, via: 'web' }), databasesOf: async () => undefined, openCopy: async () => ({}) });
  assert.equal(await code(inspector.sources({ sessionId: 's', action: 'scripts' })), 'INSPECTOR_FAILED');
  assert.equal(await code(inspector.sources({ sessionId: 's', action: 'scripts' })), 'ok');
  assert.deepEqual(sent, ['Debugger.enable', 'Debugger.enable']);
});
