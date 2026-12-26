// @ts-check
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { DIGEST } from '../../../../../shared/domain/values/state/digests.constants.mjs';

const validEntry = value => DIGEST.test(value?.key) && typeof value.lockfileAbsent === 'boolean';

/**
 * Memoizes the dependency key of an immutable commit. The identity carries the commit SHA, toolchain, registry
 * and the Runner source hash, so any input or code change misses the cache; a corrupt entry is recomputed.
 */
export async function withDependencyKeyCache(root, identity, compute) {
  const name = `preflight/dependency-keys/${createHash('sha256').update(JSON.stringify(identity)).digest('hex')}.json`;
  const file = await ownedPath(root, name);
  try {
    const cached = JSON.parse(await readFile(file, 'utf8'));
    if (validEntry(cached)) return cached;
  } catch { /* absent or unreadable: recompute */ }
  const fingerprint = await compute();
  const entry = { key: fingerprint.key, lockfileAbsent: fingerprint.lockfileAbsent };
  // A package outside the project can change without a new commit: its key is never remembered.
  if (validEntry(entry) && !fingerprint.outside) {
    await mkdir(await ownedPath(root, 'preflight/dependency-keys'), { recursive: true, mode: 0o700 });
    const temporary = await ownedPath(root, `${name}.${randomUUID()}.tmp`);
    await writeFile(temporary, JSON.stringify(entry), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  }
  return fingerprint;
}
