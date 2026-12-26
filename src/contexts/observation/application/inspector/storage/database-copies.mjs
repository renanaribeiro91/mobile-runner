// @ts-check
import { COPY_FRESH_MS } from './database-copies.constants.mjs';

/** @typedef {{ main: Buffer, wal?: Buffer }} DatabaseFiles */
/** @typedef {{ schema(): any[], query(request: any): any, close(): Promise<void> }} DatabaseCopy */

/** The app's SQLite files opened as a copy on this computer: one per session and database, held as a promise so two calls at once share it instead of each opening (and leaking) its own.
 * @param {{ openCopy: (copy: DatabaseFiles & { name: string }) => Promise<DatabaseCopy>, now: () => number }} deps */
export function createDatabaseCopies({ openCopy, now }) {
  /** @type {Map<string, { copy: Promise<DatabaseCopy>, at: number }>} */
  const copies = new Map();
  const release = async (/** @type {{ copy: Promise<DatabaseCopy> }} */ held) => { try { await (await held.copy).close(); } catch { /* it never opened */ } };

  /** @param {string} sessionId @param {{ read(name: string): Promise<DatabaseFiles> }} source @param {string} name */
  async function copyOf(sessionId, source, name) {
    const key = `${sessionId}\n${name}`;
    const held = copies.get(key);
    if (held && now() - held.at < COPY_FRESH_MS) return held.copy;
    if (held) { copies.delete(key); void release(held); }
    const made = { copy: (async () => openCopy({ ...(await source.read(name)), name }))(), at: now() };
    copies.set(key, made);
    // A copy that fails to open is not kept; one that opens after its session was closed is closed at once.
    made.copy.catch(() => { if (copies.get(key) === made) copies.delete(key); });
    return made.copy;
  }

  async function dropCopies(/** @type {string} */ sessionId) {
    const mine = [...copies].filter(([key]) => key.startsWith(`${sessionId}\n`));
    for (const [key] of mine) copies.delete(key);
    await Promise.all(mine.map(([, held]) => release(held)));
  }

  return { copyOf, dropCopies };
}
