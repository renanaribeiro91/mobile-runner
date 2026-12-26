// @ts-check
import { readFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ownedPath, writePrivate } from '../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../shared/files/content/raw-fs.mjs';
import { createWorkQueue } from '../../../shared/process/execution/child/work-queue.mjs';

/**
 * A small file of the Runner that remembers the latest `keep` entries by key; writes are one at a time. Missing or unreadable, nothing is known.
 * @template T @param {{ file: string, keep: number, at: (entry: T) => number }} options `at` says when an entry was last used
 */
export function createRecentRecord({ file, keep, at }) {
  const { run } = createWorkQueue();

  /** @param {string} root @returns {Promise<Record<string, T>>} */
  const read = root => readFile(path.join(root, file), 'utf8').then(text => JSON.parse(text)).then(known => known && typeof known === 'object' && !Array.isArray(known) ? known : {}).catch(() => ({}));

  /** Changes what is known and answers what `change` returned. @template R @param {string} root @param {(known: Record<string, T>) => R} change @returns {Promise<R>} */
  const update = (root, change) => run(async () => {
    const known = await read(root);
    const result = change(known);
    const kept = Object.fromEntries(Object.entries(known).sort((a, b) => at(b[1]) - at(a[1])).slice(0, keep));
    const temp = await writePrivate(root, `${path.basename(file, '.json')}-${randomUUID()}.tmp`, JSON.stringify(kept));
    await rename(temp, await ownedPath(root, file)).catch(async error => { await rm(temp, { force: true }); throw error; });
    return result;
  });

  return { read, update };
}
