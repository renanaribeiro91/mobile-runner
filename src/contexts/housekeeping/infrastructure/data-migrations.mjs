// @ts-check
import { allowed, atomicWrite, createBackup, resolveLock, snapshot } from '../../settings/infrastructure/preferences/config-backup.mjs';
import { readFile, unlink, } from 'node:fs/promises';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { dataDir, productPackage } from '../../../shared/files/paths/paths.mjs';
import { acquireRunnerLock } from '../../../shared/files/locks/runner-lock.mjs';
import { ownedPath } from '../../../shared/files/paths/owned-paths.mjs';
import { currentSchema } from './data-migrations.constants.mjs';

const appVersion = productPackage.version;
async function readVersion(root) {
  try {
    const value = JSON.parse(await readFile(await ownedPath(root, 'data-version.json', { existing: true }), 'utf8'));
    if (!Number.isSafeInteger(value?.schemaVersion) || value.schemaVersion < 1) throw new Error('Invalid schemaVersion');
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return { schemaVersion: 1 };
    throw error;
  }
}

/** Refuses what a migration must never write: anything but a map of allowed files. */
function requireFileMap(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new TypeError('Migration must return a file map');
  for (const [name, bytes] of Object.entries(result)) {
    if (!allowed(name) || name.split('/').some(part => part === '.' || part === '..' || !part) || !(typeof bytes === 'string' || Buffer.isBuffer(bytes))) throw new TypeError(`Invalid migration file: ${name}`);
  }
}

/** Undoes the files already written, newest first. */
async function putBack(root, original, written) {
  for (const name of written.reverse()) {
    if (original[name]) await atomicWrite(root, name, original[name]);
    else await unlink(await ownedPath(root, name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

/** Backs the folder up and writes the new version; a failure puts back what was there. */
async function rewrite(root, before, { migrate1to2, targetSchema, version }) {
  let original;
  const written = [];
  try {
    original = await snapshot(root);
    await createBackup(root, before.schemaVersion, original);
    const input = Object.fromEntries(Object.entries(original).filter(([name]) => allowed(name)).map(([name, bytes]) => [name, Buffer.from(bytes)]));
    const result = before.schemaVersion < targetSchema ? await migrate1to2(input) : input;
    requireFileMap(result);
    for (const [name, bytes] of Object.entries(result)) {
      if (original[name] && Buffer.from(bytes).equals(original[name])) continue;
      await atomicWrite(root, name, bytes);
      written.push(name);
    }
    const next = { schemaVersion: targetSchema, appVersion: version, migratedAt: new Date().toISOString() };
    await atomicWrite(root, 'data-version.json', JSON.stringify(next));
    written.push('data-version.json');
    return next;
  } catch (cause) {
    try {
      await putBack(root, original, written);
    } catch (rollbackError) { throw new RunnerError('DATA_MIGRATION_FAILED', { cause, rollbackError }); }
    throw new RunnerError('DATA_MIGRATION_FAILED', { cause });
  }
}

/** @param {string} root @param {{ migrate1to2?: (files: Record<string, Buffer>) => Record<string, string | Buffer> | Promise<Record<string, string | Buffer>>, targetSchema?: number, version?: string, lock?: Awaited<ReturnType<typeof acquireRunnerLock>> }} options */
export async function migrateDataDir(root = dataDir, { migrate1to2, targetSchema = currentSchema, version = appVersion, lock: heldLock } = {}) {
  if (!Number.isSafeInteger(targetSchema) || targetSchema < 1 || targetSchema > 2 || (targetSchema === 2 && typeof migrate1to2 !== 'function')) throw new TypeError('Invalid migration target or migration');
  // Reject a downgrade before acquiring a lock or creating any files.
  const initial = await readVersion(root).catch(error => {
    if (error.code === 'ENOENT') return { schemaVersion: 1 };
    throw error;
  });
  if (initial.schemaVersion > targetSchema) throw new RunnerError('DATA_NEWER_THAN_APP');
  const lock = await resolveLock(root, heldLock);
  try {
    const before = await readVersion(root);
    if (before.schemaVersion > targetSchema) throw new RunnerError('DATA_NEWER_THAN_APP');
    if (before.schemaVersion === targetSchema) {
      try {
        await ownedPath(root, 'data-version.json', { existing: true });
        return before;
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return await rewrite(root, before, { migrate1to2, targetSchema, version });
  } finally { if (!heldLock) await lock.release(); }
}
