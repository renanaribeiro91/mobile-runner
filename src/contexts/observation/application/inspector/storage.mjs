// @ts-check
import { NO_HTTPONLY } from '../../domain/inspector/inspector-text.mjs';
import { indexedDbListing, indexedDbRows } from '../../infrastructure/inspector/storage/indexed-db.mjs';
import { createDatabaseCopies } from './database-copies.mjs';
import { evaluate, invalid, read } from './page-reading.mjs';

const STORAGE_KINDS = ['local', 'session', 'cookies', 'indexeddb', 'sqlite'];
const EDITS = ['get', 'set', 'remove'];
const MAX_ITEMS = 200;
const MAX_VALUE = 500;
const ONLY_READABLE = 'Aqui aparecem só os cookies que a própria página consegue ler; os protegidos, que ela não lê, não aparecem por este caminho.';

/** @typedef {import('../../infrastructure/inspector/connection/hub.mjs').PageLink} PageLink */
/** @typedef {{ sessionId: string, kind: string, action?: string, key?: string, value?: string, database?: string, table?: string, sql?: string, limit?: number, offset?: number }} StorageRequest */

const pageStore = (/** @type {string} */ kind) => kind === 'local' ? 'localStorage' : 'sessionStorage';
const cookie = (/** @type {any} */ item, /** @type {number} */ expires) => ({ name: item.name, value: String(item.value).slice(0, MAX_VALUE), domain: item.domain, path: item.path, httpOnly: item.httpOnly, secure: item.secure, expires });

/**
 * What the app keeps: localStorage, sessionStorage, cookies, and the databases (IndexedDB in the page, SQLite files on the device), listed, described and read through one door.
 * @param {{ linkOf: (sessionId: string) => Promise<{ link: PageLink, via: 'web' | 'cdp' | 'agent' }>,
 *   databasesOf: (sessionId: string) => Promise<{ kind: 'sqlite', list(): Promise<{ name: string, size?: number }[]>, read(name: string): Promise<import('./database-copies.mjs').DatabaseFiles> } | undefined>,
 *   openCopy: Parameters<typeof createDatabaseCopies>[0]['openCopy'], webkitOf: (sessionId: string) => PageLink | undefined, now: () => number }} deps
 */
export function createStorageReader({ linkOf, databasesOf, openCopy, webkitOf, now }) {
  const { copyOf, dropCopies } = createDatabaseCopies({ openCopy, now });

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

  /** The page's whole cookie jar (HttpOnly included) from the Web Inspector connection, in the protocol's units; nothing when that connection is not attached or does not answer. */
  async function webkitCookies(/** @type {string} */ sessionId) {
    try {
      const answer = await webkitOf(sessionId)?.command('Page.getCookies', {});
      return Array.isArray(answer?.cookies) ? answer.cookies.slice(0, MAX_ITEMS).map((/** @type {any} */ item) => cookie(item, item.session ? -1 : item.expires / 1000)) : undefined;
    } catch { return undefined; }
  }

  async function protocolCookies(/** @type {PageLink} */ link) {
    try {
      const { cookies } = await link.command('Network.getCookies', { urls: [await evaluate(link, 'location.href')] });
      return Array.isArray(cookies) ? cookies.slice(0, MAX_ITEMS).map((/** @type {any} */ item) => cookie(item, item.expires)) : undefined;
    } catch { return undefined; }
  }

  async function cookiesOf(/** @type {string} */ sessionId, /** @type {PageLink} */ link, /** @type {string} */ via) {
    // The agent's own Network.getCookies only reads document.cookie: its answer would hide the jar of the Web Inspector.
    const whole = via === 'agent' ? undefined : await protocolCookies(link);
    if (whole) return { items: whole };
    const items = await read(link, `document.cookie.split('; ').filter(Boolean).map(function (pair) { var at = pair.indexOf('='); return { name: pair.slice(0, at), value: pair.slice(at + 1).slice(0, ${MAX_VALUE}) }; })`);
    const jar = via === 'agent' ? await webkitCookies(sessionId) : undefined;
    if (jar) return { items: [...jar, ...items.filter((/** @type {{ name: string }} */ item) => !jar.some((/** @type {{ name: string }} */ known) => known.name === item.name))].slice(0, MAX_ITEMS) };
    return { items, note: via === 'agent' ? NO_HTTPONLY : ONLY_READABLE };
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
