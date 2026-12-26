// @ts-check
import { indexedDbListing, indexedDbRows } from '../../../infrastructure/inspector/storage/indexed-db.mjs';
import { createCookieReader } from './cookies.mjs';
import { createDatabaseCopies } from './database-copies.mjs';
import { evaluate, invalid, read } from '../page/page-reading.mjs';
import { STORAGE_KINDS, EDITS, MAX_ITEMS, MAX_VALUE } from './storage.constants.mjs';

/** @typedef {import('../../../infrastructure/inspector/connection/hub.mjs').PageLink} PageLink */
/** @typedef {{ sessionId: string, kind: string, action?: string, key?: string, value?: string, database?: string, table?: string, sql?: string, limit?: number, offset?: number }} StorageRequest */

const pageStore = (/** @type {string} */ kind) => kind === 'local' ? 'localStorage' : 'sessionStorage';

/**
 * What the app keeps: localStorage, sessionStorage, cookies, and the databases (IndexedDB in the page, SQLite files on the device), listed, described and read through one door.
 * @param {{ linkOf: (sessionId: string) => Promise<{ link: PageLink, via: 'web' | 'cdp' | 'agent' }>,
 *   databasesOf: (sessionId: string) => Promise<{ kind: 'sqlite', list(): Promise<{ name: string, size?: number }[]>, read(name: string): Promise<import('./database-copies.mjs').DatabaseFiles> } | undefined>,
 *   openCopy: Parameters<typeof createDatabaseCopies>[0]['openCopy'], webkitOf: (sessionId: string) => PageLink | undefined, now: () => number }} deps
 */
export function createStorageReader({ linkOf, databasesOf, openCopy, webkitOf, now }) {
  const { copyOf, dropCopies } = createDatabaseCopies({ openCopy, now });
  const cookiesOf = createCookieReader(webkitOf);

  // Editing is the page's own key-value storage, as in the DevTools Application panel; cookies and databases stay read-only.
  async function edit(/** @type {StorageRequest} */ { sessionId, kind, action, key, value }) {
    if (kind !== 'local' && kind !== 'session') throw invalid('Só localStorage e sessionStorage podem ser editados.');
    if (typeof key !== 'string' || !key.length) throw invalid('Diga a chave.');
    if (action === 'set' && typeof value !== 'string') throw invalid('Diga o valor.');
    const { link } = await linkOf(sessionId);
    const store = pageStore(kind);
    if (action === 'get') return { kind, key, value: await read(link, `${store}.getItem(${JSON.stringify(key)})`) };
    await read(link, action === 'set' ? `(${store}.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)}), true)` : `(${store}.removeItem(${JSON.stringify(key)}), true)`);
    return { kind, key, ...(action === 'set' ? { saved: true } : { removed: true }) };
  }

  async function sqlite(/** @type {StorageRequest} */ { sessionId, kind, action, database, table, sql, limit, offset }) {
    const source = await databasesOf(sessionId);
    if (action === 'databases') return { kind, databases: source ? await source.list() : [] };
    if (!source) throw invalid('O app não tem banco SQLite nesta sessão.');
    if (typeof database !== 'string') throw invalid('Diga o banco.');
    const copy = await copyOf(sessionId, source, database);
    return { kind, ...(action === 'schema' ? { tables: copy.schema() } : copy.query({ table, sql, limit, offset })) };
  }

  async function indexedDb(/** @type {PageLink} */ link, /** @type {StorageRequest} */ { kind, action, database, table, limit, offset }) {
    if (action === 'databases') return { kind, databases: (await read(link, indexedDbListing)).map((/** @type {any} */ item) => ({ name: item.name })) };
    if (!database) throw invalid('Diga o banco.');
    if (action === 'schema') return { kind, tables: (await read(link, indexedDbListing)).find((/** @type {any} */ item) => item.name === database)?.stores ?? [] };
    if (typeof table !== 'string') throw invalid('Num navegador a leitura é por object store: diga table.');
    return { kind, ...(await read(link, indexedDbRows(database, table, Math.min(Math.max(1, Math.trunc(limit ?? 100)), 500), Math.max(0, Math.trunc(offset ?? 0))))) };
  }

  /** @param {StorageRequest} asked */
  async function storage(asked) {
    const request = { ...asked, action: asked.action ?? 'databases' };
    const { sessionId, kind } = request;
    if (!STORAGE_KINDS.includes(kind)) throw invalid(`kind: ${STORAGE_KINDS.join(', ')}.`);
    if (EDITS.includes(request.action)) return edit(request);
    if (kind === 'sqlite') return sqlite(request);
    const { link, via } = await linkOf(sessionId);
    if (kind === 'indexeddb') return indexedDb(link, request);
    const origin = await read(link, 'location.origin');
    if (kind === 'cookies') return { origin, kind, ...await cookiesOf(sessionId, link, via) };
    return { origin, kind, items: await read(link, `(function (store) { return Object.keys(store).slice(0, ${MAX_ITEMS}).map(function (key) { return { key: key, value: String(store.getItem(key)).slice(0, ${MAX_VALUE}) }; }); })(${pageStore(kind)})`) };
  }

  return { storage, dropCopies };
}
