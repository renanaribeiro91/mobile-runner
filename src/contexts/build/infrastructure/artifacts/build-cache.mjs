// @ts-check
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { writePrivate } from '../../../../shared/files/owned-paths.mjs';
import path from 'node:path';
import { artifactDigest } from './collect.mjs';

// Bump when the config the Runner injects into the app changes, so builds made with the old injection are not reused.
const INJECTION_VERSION = 5;
const KEPT_PER_SCOPE = 3;
/** Same native inputs (native-inputs.mjs) and same dev-server address produce the same binary, so the key is exactly those. */
export const nativeBuildKey = ({ inputs, liveAddress }) =>
  createHash('sha256').update(JSON.stringify([inputs, liveAddress ?? null, INJECTION_VERSION])).digest('hex');

const entryName = key => `build-cache/${key}.json`;

export function createBuildCache(root) {
  const flights = new Map();
  const readEntry = async name => JSON.parse(await readFile(path.join(root, 'build-cache', name), 'utf8'));
  return {
    /** The recorded build, only if its artifact is still byte-for-byte what was recorded and, when asked, was built for the same Live Reload token. */
    async find(key, expected) {
      let entry;
      try { entry = JSON.parse(await readFile(path.join(root, entryName(key)), 'utf8')); } catch { return null; }
      if (!entry?.receipt?.file || (expected && entry.liveToken !== expected.liveToken)) return null;
      const digest = await artifactDigest(entry.receipt.file, entry.receipt.kind).catch(() => null);
      return digest?.sha256 === entry.receipt.sha256 ? entry : null;
    },
    /** Whether an earlier build of this project and platform is recorded: a miss then means its native code changed. */
    async hasScope(scope) {
      for (const name of await readdir(path.join(root, 'build-cache')).catch(() => [])) {
        if (await readEntry(name).then(entry => entry.scope === scope, () => false)) return true;
      }
      return false;
    },
    async save(key, receipt, liveToken, scope) {
      await mkdir(path.join(root, 'build-cache'), { recursive: true, mode: 0o700 });
      await rm(path.join(root, entryName(key)), { force: true });
      await writePrivate(root, entryName(key), JSON.stringify({ receipt, ...(liveToken ? { liveToken } : {}), ...(scope ? { scope } : {}), savedAt: Date.now() }));
      if (!scope) return;
      const same = [];
      for (const name of await readdir(path.join(root, 'build-cache')).catch(() => [])) {
        const entry = await readEntry(name).catch(() => null);
        if (entry?.scope === scope) same.push({ name, savedAt: entry.savedAt ?? 0 });
      }
      for (const { name } of same.sort((a, b) => b.savedAt - a.savedAt).slice(KEPT_PER_SCOPE)) await rm(path.join(root, 'build-cache', name), { force: true });
    },
    /** One build of a key at a time: a session that wants the same binary waits for the one compiling it, then finds it recorded. */
    async exclusive(key, signal, task) {
      const before = flights.get(key) ?? Promise.resolve();
      let onAbort;
      const aborted = new Promise((_, reject) => { onAbort = () => reject(signal.reason); signal?.addEventListener('abort', onAbort, { once: true }); });
      const run = Promise.race([before.catch(() => {}), aborted]).then(() => { signal?.throwIfAborted(); return task(); });
      const tail = run.catch(() => {});
      flights.set(key, tail);
      try { return await run; } finally { signal?.removeEventListener('abort', onAbort); if (flights.get(key) === tail) flights.delete(key); }
    },
  };
}
