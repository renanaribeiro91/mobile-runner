import type { Page, Selection, StorageCall } from '../types/storage.types';
import { PAGE } from '../constants/storage-page.constants.ts';
import type { Item } from '../types/storage-page.types';

const whole = (columns: string[], rows: Item[]): Page => ({ columns, rows, offset: 0, more: false });

/** One page of what is selected in the tree, always as columns and rows; null while a database has no table or query chosen. */
export async function readPage(call: StorageCall, { kind, database, table, sql }: Selection, offset: number): Promise<{ page: Page | null; cookieNote?: string }> {
  if (kind === 'indexeddb' || kind === 'sqlite') {
    if (!table && !sql) return { page: null };
    const result = await call({ kind, action: 'query', database, limit: PAGE, offset, ...(table ? { table } : { sql }) });
    return { page: kind === 'sqlite' ? result : { ...result, columns: ['Chave', 'Valor'], rows: result.rows.map((row: Item) => ({ Chave: row.key, Valor: row.value })) } };
  }
  const { items, note } = await call({ kind }) as { items: Item[]; note?: unknown };
  if (kind !== 'cookies') return { page: whole(['Chave', 'Valor'], items.map(item => ({ Chave: item.key, Valor: item.value }))) };
  return { page: whole(['Nome', 'Valor', 'Domínio', 'Caminho'], items.map(item => ({ Nome: item.name, Valor: item.value, Domínio: item.domain ?? '', Caminho: item.path ?? '' }))),
    ...(typeof note === 'string' ? { cookieNote: note } : {}) };
}
