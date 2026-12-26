import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInspector } from '../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';
import { sweepCopies } from '../../../../../../src/contexts/observation/infrastructure/inspector/storage/sqlite.mjs';

const source = { kind: 'sqlite', list: async () => [{ name: 'app.db' }], read: async () => ({ main: Buffer.alloc(0) }) };
const make = () => {
  const state = { opened: 0, closed: 0, release: undefined };
  const gate = new Promise(resolve => { state.release = resolve; });
  const openCopy = async () => { state.opened++; await gate; return { schema: () => [{ name: 't' }], query: () => ({ columns: [], rows: [], offset: 0, more: false }), close: async () => { state.closed++; } }; };
  const inspector = createInspector({ hub: { close: async () => {} }, linkOf: async () => ({ link: {}, via: 'cdp' }), databasesOf: async () => source, openCopy });
  return { state, inspector };
};

test('schema e query ao mesmo tempo compartilham uma só cópia do banco', async () => {
  const { state, inspector } = make();
  const both = Promise.all([inspector.storage({ sessionId: 's', kind: 'sqlite', action: 'schema', database: 'app.db' }), inspector.storage({ sessionId: 's', kind: 'sqlite', action: 'query', database: 'app.db', table: 't' })]);
  state.release();
  await both;
  assert.equal(state.opened, 1);
  await inspector.close('s');
  assert.equal(state.closed, 1);
});

test('a sessão que fecha com a cópia ainda abrindo fecha o que abriu', async () => {
  const { state, inspector } = make();
  const reading = inspector.storage({ sessionId: 's', kind: 'sqlite', action: 'schema', database: 'app.db' }).catch(() => {});
  await new Promise(resolve => setTimeout(resolve, 20));
  const closing = inspector.close('s');
  state.release();
  await Promise.all([reading, closing]);
  assert.equal(state.opened, 1);
  assert.equal(state.closed, 1);
});

test('ao iniciar, as cópias antigas da pasta temporária somem e as recentes ficam', async () => {
  const base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-sweep-')));
  const old = path.join(base, 'mr-sql-velha'), fresh = path.join(base, 'mr-sql-nova'), other = path.join(base, 'outra');
  for (const folder of [old, fresh, other]) await mkdir(folder);
  const longAgo = new Date(Date.now() - 3600_000);
  await utimes(old, longAgo, longAgo);
  await sweepCopies(base);
  const { readdir } = await import('node:fs/promises');
  assert.deepEqual((await readdir(base)).sort(), ['mr-sql-nova', 'outra']);
  await rm(base, { recursive: true, force: true });
});
