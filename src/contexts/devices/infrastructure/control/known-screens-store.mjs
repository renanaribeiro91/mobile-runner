// @ts-check
import { randomUUID } from 'node:crypto';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { mkdir, readFile, rename, writeFile } from '../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { FILE } from './known-screens-store.constants.mjs';
import { createWorkQueue } from '../../../../shared/process/execution/child/work-queue.mjs';

/** @typedef {import('../../domain/known-screens/known-screen.d.mts').KnownScreens} KnownScreens */
const missing = (/** @type {any} */ error) => error?.code === 'ENOENT';

/** What is known of each project's screens, in the Runner's own folder and never in the app's. It leaves with the project when the project is removed. @param {string} root */
export function createKnownScreensStore(root) {
  /** @type {Map<string, Promise<KnownScreens>>} */
  const held = new Map();
  const changes = createWorkQueue();
  const fileOf = (/** @type {string} */ project) => ownedPath(root, `projects/${project}/${FILE}`);

  /** @returns {Promise<KnownScreens>} */
  async function load(/** @type {string} */ project) {
    const file = await fileOf(project);
    /** @type {string} */ let text;
    try { text = await readFile(file, 'utf8'); } catch (error) { if (missing(error)) return { paths: [], notices: [] }; throw error; }
    try { const { paths, notices } = JSON.parse(text); if (Array.isArray(paths) && Array.isArray(notices)) return { paths, notices }; } catch { /* a damaged file is put aside below */ }
    await rename(file, `${file}.danificado`);
    return { paths: [], notices: [] };
  }
  function read(/** @type {string} */ project) {
    const known = held.get(project) ?? load(project);
    held.set(project, known);
    known.catch(() => held.delete(project));
    return known;
  }
  /** One change at a time: `change` gets what is known and answers what it becomes. */
  function update(/** @type {string} */ project, /** @type {(known: KnownScreens) => KnownScreens} */ change) {
    return changes.run(async () => {
      const next = change(await read(project)), file = await fileOf(project), draft = `${file}.${randomUUID()}`;
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(draft, JSON.stringify(next, null, 2), { mode: 0o600 });
      await rename(draft, file);
      held.set(project, Promise.resolve(next));
      return next;
    });
  }
  return { read, update, forget: (/** @type {string} */ project) => { held.delete(project); } };
}
