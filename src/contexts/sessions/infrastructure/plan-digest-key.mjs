// @ts-check
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { ownedPath, writePrivate } from '../../../shared/files/paths/owned-paths.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';

// Per-installation secret: plans remain stable across core restarts without revealing their inputs.
// Windows reports every file as 0o666 and has no uid: the profile's ACL is what keeps the key private there.
export async function getPlanDigestKey(root, { platform = process.platform } = {}) {
  const name = 'plan-digest-key.v1';
  try { await writePrivate(root, name, randomBytes(32)); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const file = await ownedPath(root, name, { existing: true });
  const metadata = await stat(file);
  requireCondition(metadata.isFile() && (platform === 'win32' ||
    ((metadata.mode & 0o077) === 0 && (process.getuid?.() === undefined || metadata.uid === process.getuid()))), 'CONFIG_INVALID');
  const key = await readFile(file);
  requireCondition(key.length === 32, 'CONFIG_INVALID');
  return key;
}
