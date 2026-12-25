import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { openCopy } from '../../../../../../src/contexts/observation/infrastructure/inspector/storage/sqlite.mjs';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mr-sqlfx-'));
  const file = path.join(directory, 'app.db');
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, photo BLOB); CREATE VIEW names AS SELECT name FROM users; CREATE TABLE \"we\"\"ird\" (x)");
  const insert = db.prepare('INSERT INTO users (name, photo) VALUES (?, ?)');
  for (let n = 1; n <= 7; n++) insert.run(`pessoa ${n}`, n === 1 ? new Uint8Array([1, 2, 3]) : null);
  db.close();
  return { main: await readFile(file), cleanup: () => rm(directory, { recursive: true, force: true }) };
}

test('lista tabelas e views com colunas e contagem', async () => {
  const { main, cleanup } = await fixture();
  const copy = await openCopy({ main, name: 'app.db' });
  try {
    const schema = copy.schema();
    assert.deepEqual(schema.map(item => [item.name, item.type, item.rows]), [['names', 'view', undefined], ['users', 'table', 7], ['we"ird', 'table', 0]]);
    assert.deepEqual(schema.find(item => item.name === 'users').columns, [
      { name: 'id', type: 'INTEGER', primaryKey: true, notNull: false }, { name: 'name', type: 'TEXT', primaryKey: false, notNull: true }, { name: 'photo', type: 'BLOB', primaryKey: false, notNull: false }]);
  } finally { await copy.close(); await cleanup(); }
});

test('consulta em páginas, com blob resumido e aviso de que há mais', async () => {
  const { main, cleanup } = await fixture();
  const copy = await openCopy({ main, name: 'app.db' });
  try {
    const first = copy.query({ table: 'users', limit: 3 });
    assert.deepEqual(first.columns, ['id', 'name', 'photo']);
    assert.equal(first.rows.length, 3); assert.equal(first.more, true); assert.equal(first.rows[0].photo, '[3 bytes]');
    const last = copy.query({ sql: 'select name from users order by id;', limit: 3, offset: 6 });
    assert.deepEqual(last.rows, [{ name: 'pessoa 7' }]); assert.equal(last.more, false);
    assert.equal(copy.query({ table: 'users', limit: 100000 }).rows.length, 7);
  } finally { await copy.close(); await cleanup(); }
});

test('só lê: escrita, várias instruções e tabela inexistente são recusadas e nada muda', async () => {
  const { main, cleanup } = await fixture();
  const copy = await openCopy({ main, name: 'app.db' });
  try {
    for (const sql of ['delete from users', 'drop table users', 'select 1; delete from users', 'pragma writable_schema=1', 'insert into users (name) values (1)'])
      assert.throws(() => copy.query({ sql }), { code: 'ARGUMENT_INVALID' }, sql);
    assert.throws(() => copy.query({ table: 'nao_existe' }), { code: 'ARGUMENT_INVALID' });
    assert.throws(() => copy.query({ sql: 'with x as (delete from users returning *) select * from x' }), { code: 'ARGUMENT_INVALID' });
    assert.equal(copy.schema().find(item => item.name === 'users').rows, 7);
  } finally { await copy.close(); await cleanup(); }
});

test('arquivo que não é SQLite vira DATABASE_UNREADABLE', async () => {
  await assert.rejects(openCopy({ main: Buffer.from('isto não é um banco'.repeat(20)), name: 'x.db' }), { code: 'DATABASE_UNREADABLE' });
});
