import { readFile, rm } from 'node:fs/promises';
import { rename } from '../../../shared/files/content/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ownedPath, writePrivate } from '../../../shared/files/paths/owned-paths.mjs';
import { FILE, KEEP } from './install-store.constants.mjs';

/**
 * The installs the Runner made or is making. Memory is the truth and every change is written whole, one write at a time, so installs running side by side never lose each other's entries.
 * @param {{ root: string, isActive: (item: any) => boolean }} options
 */
export function createInstallStore({ root, isActive }) {
  /** @type {Map<string, any>} */ const items = new Map();
  let queue = Promise.resolve();
  let loaded;
  const flush = () => {
    const finished = [...items.values()].filter(item => !isActive(item)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const old of finished.slice(KEEP)) items.delete(old.id);
    const text = JSON.stringify([...items.values()], null, 2);
    const written = queue.then(async () => {
      const temp = await writePrivate(root, `installs-${randomUUID()}.tmp`, text);
      await rename(temp, await ownedPath(root, FILE)).catch(async error => { await rm(temp, { force: true }); throw error; });
    });
    queue = written.catch(() => {});
    return written;
  };
  return {
    load: () => loaded ??= readFile(path.join(root, FILE), 'utf8').then(text => { for (const item of JSON.parse(text)) if (item?.id && typeof item.createdAt === 'string' && typeof item.updatedAt === 'string') items.set(item.id, item); }).catch(async error => {
      // An unreadable history is kept aside before a new one starts, so the next write does not erase it.
      if (error.code !== 'ENOENT') await rename(path.join(root, FILE), path.join(root, `installs.corrompido-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)).catch(() => {});
    }),
    list: () => [...items.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    get: id => items.get(id),
    /** Forgets the operations and returns once the rest is on disk. */
    remove: ids => { for (const id of ids) items.delete(id); return flush(); },
    /** Stores the operation and returns once it is on disk. */
    save: operation => { items.set(operation.id, operation); return flush(); },
  };
}
