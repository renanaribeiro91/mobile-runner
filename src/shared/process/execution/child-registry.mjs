// @ts-check
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { rename } from '../../files/raw-fs.mjs';
import path from 'node:path';
import { processIdentity } from '../../files/runner-lock.mjs';
import { killTree } from '../termination/kill-tree.mjs';
import { dataDir } from '../../files/paths.mjs';

/**
 * The long-lived processes this Runner started on its own (the device control agent, an emulator), each with the start time that proves the pid is still the same program.
 * A normal end forgets them; a crash or a kill leaves them recorded, and the next start of the Runner ends what is still running (`reap`), so nothing is left behind with no owner.
 * @param {{ file?: string, identity?: (pid: number) => Promise<string | null>, terminate?: (pid: number) => Promise<void>, signal?: (pid: number) => void }} [deps]
 */
export function createChildRegistry({ file = path.join(dataDir, 'runtime', 'children.json'), identity = processIdentity, terminate = killTree, signal = pid => process.kill(pid, 'SIGTERM') } = {}) {
  let queue = Promise.resolve();
  /** @returns {Promise<{ pid: number, startedAt: string }[]>} */
  const read = () => readFile(file, 'utf8').then(text => JSON.parse(text), () => []);
  /** One change at a time, so two writers never lose each other's entry. @param {(list: { pid: number, startedAt: string }[]) => { pid: number, startedAt: string }[]} change */
  const update = change => (queue = queue.then(async () => {
    const next = change(await read());
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    await rename(`${file}.tmp`, file);
  }).catch(() => {}));
  return {
    /** @param {number | undefined} pid */
    async remember(pid) {
      if (!pid) return;
      const startedAt = await identity(pid).catch(() => null);
      if (startedAt) await update(list => [...list.filter(item => item.pid !== pid), { pid, startedAt }]);
    },
    /** @param {number | undefined} pid */
    forget: pid => update(list => list.filter(item => item.pid !== pid)),
    /** Ends what a previous run left recorded and still running (and, at a normal quit, what this run still holds); a pid taken by another program since is never touched. */
    async reap() {
      const left = await read();
      for (const { pid, startedAt } of left) {
        if (await identity(pid).catch(() => null) !== startedAt) continue;
        await terminate(pid).catch(() => {});
        // A process that leads no group of its own (a Gradle daemon) survives the group signal: it is ended by its pid.
        if (await identity(pid).catch(() => null) === startedAt) try { signal(pid); } catch { /* gone meanwhile */ }
      }
      await update(() => []);
      return left.length;
    },
  };
}

export const childRegistry = createChildRegistry();
