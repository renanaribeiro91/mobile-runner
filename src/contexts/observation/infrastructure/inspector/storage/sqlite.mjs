// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

const MAX_ROWS = 500;
const MAX_CELL = 2000;
const READ = /^\s*(select|with)\b/i;
const quote = (/** @type {string} */ name) => `"${name.replaceAll('"', '""')}"`;

/** One cell as the panel shows it: bytes and big numbers do not fit JSON. @param {unknown} value */
function cell(value) {
  if (value instanceof Uint8Array) return `[${value.byteLength} bytes]`;
  if (typeof value === 'bigint') return String(value);
  return typeof value === 'string' && value.length > MAX_CELL ? `${value.slice(0, MAX_CELL)}…` : value;
}

/**
 * A SQLite file the app keeps on a device, copied here and opened read-only: nothing the person types can change the app's data.
 * @param {{ main: Buffer, wal?: Buffer, name: string }} copy
 */
export async function openCopy({ main, wal, name }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mr-sql-'));
  const file = path.join(directory, path.basename(name));
  await writeFile(file, main);
  // The write-ahead log holds what the app wrote last; opening the copy without it would show an older database.
  if (wal?.length) await writeFile(`${file}-wal`, wal);
  let database;
  try {
    database = new DatabaseSync(file, { readOnly: true });
    database.exec('PRAGMA query_only = ON');
    database.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (error) {
    try { database?.close(); } catch { /* never opened */ }
    await rm(directory, { recursive: true, force: true });
    const message = /** @type {Error} */ (error).message;
    throw new RunnerError('DATABASE_UNREADABLE', { reason: /not a database|encrypted/i.test(message) ? 'Banco criptografado (SQLCipher) ou que não é SQLite: o Runner não lê sem a chave.' : message.slice(0, 200) });
  }
  const db = database;
  return {
    /** Tables and views, with columns and row count. */
    schema() {
      const entries = /** @type {{ name: string, type: string, sql: string | null }[]} */ (db.prepare("SELECT name, type, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name").all());
      return entries.map(entry => {
        const columns = /** @type {any[]} */ (db.prepare(`PRAGMA table_info(${quote(entry.name)})`).all()).map(column => ({ name: column.name, type: column.type, primaryKey: column.pk > 0, notNull: column.notnull === 1 }));
        const rows = entry.type === 'table' ? Number(/** @type {any} */ (db.prepare(`SELECT count(*) AS n FROM ${quote(entry.name)}`).get()).n) : undefined;
        return { name: entry.name, type: entry.type, columns, ...(rows === undefined ? {} : { rows }), sql: entry.sql ?? '' };
      });
    },
    /** A page of one table or of a SELECT; never more than 500 rows. @param {{ table?: string, sql?: string, limit?: number, offset?: number }} request */
    query({ table, sql, limit = 100, offset = 0 }) {
      const count = Math.min(Math.max(1, Math.trunc(limit)), MAX_ROWS);
      const from = Math.max(0, Math.trunc(offset));
      let source;
      if (table !== undefined) {
        if (!this.schema().some(entry => entry.name === table)) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Essa tabela não existe neste banco.' });
        source = `SELECT * FROM ${quote(table)}`;
      } else {
        const text = String(sql ?? '').trim().replace(/;+\s*$/, '');
        if (!READ.test(text) || text.includes(';')) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Só uma consulta SELECT por vez: o banco do app é lido sem alteração.' });
        source = text;
      }
      try {
        const rows = /** @type {Record<string, unknown>[]} */ (db.prepare(`SELECT * FROM (${source}) LIMIT ? OFFSET ?`).all(count + 1, from));
        const more = rows.length > count;
        const shown = (more ? rows.slice(0, count) : rows).map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, cell(value)])));
        return { columns: shown.length ? Object.keys(shown[0]) : [], rows: shown, offset: from, more };
      } catch (error) { throw new RunnerError('ARGUMENT_INVALID', { reason: /** @type {Error} */ (error).message.slice(0, 200) }); }
    },
    async close() { try { db.close(); } catch { /* already closed */ } await rm(directory, { recursive: true, force: true }); },
  };
}

/** Removes the database copies an earlier run left in the temp folder (a crash or a stop mid-open): none of them is in use when the core starts. */
export async function sweepCopies(directory = os.tmpdir(), olderThanMs = 60_000) {
  for (const name of await readdir(directory).catch(() => /** @type {string[]} */ ([]))) {
    if (!name.startsWith('mr-sql-')) continue;
    const found = path.join(directory, name);
    const age = Date.now() - (await stat(found).then(info => info.mtimeMs, () => Date.now()));
    if (age >= olderThanMs) await rm(found, { recursive: true, force: true }).catch(() => {});
  }
}
