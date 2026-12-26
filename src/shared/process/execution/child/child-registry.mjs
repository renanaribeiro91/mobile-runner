// @ts-check
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../../files/content/raw-fs.mjs';
import path from 'node:path';
import { processIdentity } from '../../../files/locks/process-identity.mjs';
import { killTree } from '../../termination/kill-tree.mjs';
import { dataDir } from '../../../files/paths/paths.mjs';

/**
 * The long-lived processes this Runner started on its own (the device control agent, an emulator), each with the start time that proves the pid is still the same program.
 * Each Runner writes a file of its own, so two never lose each other's entries, and each entry names the Runner that started it: another one still open on the same data folder (a session of the command line beside the app) keeps what is its own.
 * A normal end forgets them; a crash or a kill leaves them recorded, and the next start of the Runner ends what is still running (`reap`), so nothing is left behind with no owner.
 * @param {{ file?: string, owner?: number, identity?: (pid: number) => Promise<string | null>, terminate?: (pid: number) => Promise<void>, signal?: (pid: number) => void }} [deps]
 */
export function createChildRegistry({ file = path.join(dataDir, 'runtime', 'children.json'), owner = process.pid, identity = processIdentity, terminate = killTree, signal = pid => process.kill(pid, 'SIGTERM') } = {}) {
  const folder = path.dirname(file), name = path.basename(file, '.json'), own = path.join(folder, `${name}-${owner}.json`);
  let queue = Promise.resolve();
  /** @typedef {{ pid: number, startedAt: string, owner?: { pid: number, startedAt: string } }} Child */
  /** @type {Promise<string | null> | undefined} */
  let self;
  const ownStart = () => self ??= identity(owner).catch(() => null);
  /** Whether another Runner that is still open started it. A failed look at that Runner counts as open: nothing of someone else is ended on a guess. @param {Child} child */
  const heldByOther = async ({ owner: from }) => Boolean(from) && from?.pid !== owner && await identity(/** @type {number} */ (from?.pid)).catch(() => from?.startedAt) === from?.startedAt;
  /** @param {string} from @returns {Promise<Child[]>} */
  const read = from => readFile(from, 'utf8').then(text => JSON.parse(text), () => []);
  /** The files of every Runner of this data folder. */
  const files = async () => (await readdir(folder).catch(() => [])).filter(entry => entry.startsWith(name) && entry.endsWith('.json')).map(entry => path.join(folder, entry));
  /** One change at a time, so two writers never lose each other's entry. @param {(list: Child[]) => Child[]} change */
  const update = change => (queue = queue.then(async () => {
    const next = change(await read(own));
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(`${own}.tmp`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${own}.tmp`, own);
  }).catch(() => {}));
  return {
    /** @param {number | undefined} pid */
    async remember(pid) {
      if (!pid) return;
      const startedAt = await identity(pid).catch(() => null);
      const by = await ownStart();
      if (startedAt) await update(list => [...list.filter(item => item.pid !== pid), { pid, startedAt, ...(by ? { owner: { pid: owner, startedAt: by } } : {}) }]);
    },
    /** @param {number | undefined} pid */
    forget: pid => update(list => list.filter(item => item.pid !== pid)),
    /** Ends what a previous run left recorded and still running (and, at a normal quit, what this run still holds); a pid taken by another program since is never touched. */
    async reap() {
      const left = /** @type {Child[]} */ ([]), abandoned = /** @type {string[]} */ ([]);
      for (const from of await files()) {
        const children = await read(from), held = await Promise.all(children.map(heldByOther));
        left.push(...children.filter((_, index) => !held[index]));
        // A Runner that is still open may be writing its file right now.
        const writer = Number(from.match(/-(\d+)\.json$/)?.[1]);
        if (from !== own && !held.includes(true) && !(writer && await identity(writer).catch(() => 'open'))) abandoned.push(from);
      }
      for (const { pid, startedAt } of left) {
        if (await identity(pid).catch(() => null) !== startedAt) continue;
        await terminate(pid).catch(() => {});
        // A process that leads no group of its own (a Gradle daemon) survives the group signal: it is ended by its pid.
        if (await identity(pid).catch(() => null) === startedAt) try { signal(pid); } catch { /* gone meanwhile */ }
      }
      const done = new Set(left.map(child => child.pid));
      await update(list => list.filter(child => !done.has(child.pid)));
      await Promise.all(abandoned.map(from => rm(from, { force: true })));
      return left.length;
    },
  };
}

export const childRegistry = createChildRegistry();
