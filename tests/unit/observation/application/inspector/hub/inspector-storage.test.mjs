import test from 'node:test';
import assert from 'node:assert/strict';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';

const answers = new Map();
const link = { command: async (_method, { expression }) => ({ result: { value: answers.get(expression.slice(0, 20)) ?? [] } }) };
const copy = { schema: () => [{ name: 'users', rows: 2 }], query: ({ table }) => ({ columns: ['id'], rows: [{ id: 1 }], offset: 0, more: false, table }), close: async () => {} };
const source = { kind: 'sqlite', list: async () => [{ name: 'app.db' }], read: async () => ({ main: Buffer.alloc(0) }) };
const inspector = withSource => createInspector({ hub: {}, linkOf: async () => ({ link, via: 'web' }), databasesOf: async () => withSource ? source : undefined, openCopy: async () => copy });

test('o armazenamento lista, descreve e lê o banco SQLite do aparelho pela mesma porta', async () => {
  const core = inspector(true);
  assert.deepEqual(await core.storage({ sessionId: 's', kind: 'sqlite' }), { kind: 'sqlite', databases: [{ name: 'app.db' }] });
  assert.deepEqual(await core.storage({ sessionId: 's', kind: 'sqlite', action: 'schema', database: 'app.db' }), { kind: 'sqlite', tables: [{ name: 'users', rows: 2 }] });
  assert.equal((await core.storage({ sessionId: 's', kind: 'sqlite', action: 'query', database: 'app.db', table: 'users' })).rows[0].id, 1);
});

test('sem arquivo SQLite a lista vem vazia e ler um banco recusa com o motivo', async () => {
  const core = inspector(false);
  assert.deepEqual(await core.storage({ sessionId: 's', kind: 'sqlite' }), { kind: 'sqlite', databases: [] });
  await assert.rejects(core.storage({ sessionId: 's', kind: 'sqlite', action: 'schema', database: 'app.db' }), { code: 'ARGUMENT_INVALID' });
});

test('o IndexedDB exige o banco e o object store, e um tipo desconhecido é recusado', async () => {
  const core = inspector(false);
  await assert.rejects(core.storage({ sessionId: 's', kind: 'indexeddb', action: 'schema' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(core.storage({ sessionId: 's', kind: 'indexeddb', action: 'query', database: 'loja' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(core.storage({ sessionId: 's', kind: 'cache' }), { code: 'ARGUMENT_INVALID' });
});

/** The injected agent (chobitsu) ignores returnByValue: it answers with a reference, and only the page can turn it into JSON. */
const agentLink = results => ({
  command: async (method, params) => {
    if (method === 'Runtime.evaluate') { const key = [...results.keys()].find(known => params.expression.startsWith(known)); const found = results.get(key); return found === undefined ? { result: { type: 'object', objectId: 'o-none' } } : typeof found === 'string' ? { result: { type: 'string', value: found } } : { result: { type: 'object', objectId: `o-${key}` } }; }
    if (method === 'Runtime.callFunctionOn') return params.objectId === 'o-none' ? { result: { type: 'undefined' } } : { result: { type: 'string', value: JSON.stringify(results.get(params.objectId.slice(2))) } };
    throw new Error(`inesperado ${method}`);
  },
});
const agentInspector = results => createInspector({ hub: {}, linkOf: async () => ({ link: agentLink(results), via: 'agent' }), databasesOf: async () => undefined, openCopy: async () => copy });

test('pelo agente injetado, localStorage, cookies e elementos chegam como dados, e página muda recusa em vez de devolver vazio', async () => {
  const items = [{ key: 'token', value: 'abc' }];
  const core = agentInspector(new Map([['location.origin', 'http://127.0.0.1:1'], ['(function (', items], ['document.coo', [{ name: 'sid', value: '1' }]]]));
  assert.deepEqual(await core.storage({ sessionId: 's', kind: 'local' }), { origin: 'http://127.0.0.1:1', kind: 'local', items });
  assert.deepEqual((await core.dom({ sessionId: 's', selector: 'body' })), items);
  const silent = agentInspector(new Map([['location.origin', 'http://127.0.0.1:1']]));
  await assert.rejects(silent.storage({ sessionId: 's', kind: 'session' }), { code: 'INSPECTOR_FAILED' });
  await assert.rejects(silent.dom({ sessionId: 's', selector: 'body' }), { code: 'INSPECTOR_FAILED' });
  await assert.rejects(silent.storage({ sessionId: 's', kind: 'indexeddb' }), { code: 'INSPECTOR_FAILED' });
});

test('app sem store reconhecível: uma linha de produto diz o que o Runner lê, sem pedir mudança no app', async () => {
  const answers = new Map([['window.__runnerStore ? window.__runnerStore.info()', { seen: false, instances: {}, last: 0 }]]);
  const store = createInspector({ hub: {}, linkOf: async () => ({ link: { command: async (_method, { expression }) => ({ result: { value: answers.get([...answers.keys()].find(known => expression.startsWith(known))) } }) }, via: 'agent' }), databasesOf: async () => undefined, openCopy: async () => ({}) });
  const answer = await store.store({ sessionId: 's' });
  assert.equal(answer.reason, 'NO_STORE');
  assert.match(answer.message, /^O Runner não encontrou um store neste app/);
  assert.match(answer.message, /NgRx e Redux sozinhos, sem mudar o app/);
  assert.equal(answer.message.includes('\n'), false);
  assert.doesNotMatch(answer.message, /não foi possível|falhou|erro/i);
});

test('localStorage e sessionStorage gravam, leem inteiro e apagam na própria página; cookies e bancos recusam edição', async () => {
  const stores = { localStorage: new Map([['tema', 'x'.repeat(900)]]), sessionStorage: new Map() };
  const page = (map => ({ getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: key => map.delete(key) }));
  const running = { command: async (_method, { expression }) => ({ result: { value: new Function('localStorage', 'sessionStorage', `return ${expression}`)(page(stores.localStorage), page(stores.sessionStorage)) } }) };
  const core = createInspector({ hub: {}, linkOf: async () => ({ link: running, via: 'web' }), databasesOf: async () => undefined, openCopy: async () => copy });
  assert.equal((await core.storage({ sessionId: 's', kind: 'local', action: 'get', key: 'tema' })).value.length, 900);
  assert.deepEqual(await core.storage({ sessionId: 's', kind: 'session', action: 'set', key: 'a"b', value: '' }), { kind: 'session', key: 'a"b', saved: true });
  assert.equal(stores.sessionStorage.get('a"b'), '');
  await core.storage({ sessionId: 's', kind: 'local', action: 'remove', key: 'tema' });
  assert.equal(stores.localStorage.has('tema'), false);
  await assert.rejects(core.storage({ sessionId: 's', kind: 'cookies', action: 'set', key: 'k', value: 'v' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(core.storage({ sessionId: 's', kind: 'local', action: 'set', key: 'k' }), { code: 'ARGUMENT_INVALID' });
});
