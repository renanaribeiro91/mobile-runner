// @ts-check
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, readdir, rename, rm, unlink, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { acquireRunnerLock } from '../../../shared/files/runner-lock.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';

const currentSchema = 1;
const appVersion = createRequire(import.meta.url)('../../../../package.json').version;
const allowed = name => name === 'settings.json' || name === 'catalog.json' ||
  /^projects\/[^/]+\/(manifest|config)\.json$/.test(name);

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

async function filesUnder(root, relative) {
  let target;
  try { target = await ownedPath(root, relative, { existing: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const info = await lstat(target);
  if (info.isFile()) return [relative];
  if (!info.isDirectory()) throw new Error(`Unsupported configuration entry: ${relative}`);
  const names = await readdir(target);
  return (await Promise.all(names.map(name => filesUnder(root, `${relative}/${name}`)))).flat();
}

async function snapshot(root) {
  let projects = [];
  try { projects = await readdir(await ownedPath(root, 'projects', { existing: true })); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const paths = ['settings.json', 'catalog.json', 'data-version.json',
    ...projects.flatMap(name => [`projects/${name}/manifest.json`, `projects/${name}/config.json`])];
  const files = (await Promise.all(paths.map(name => filesUnder(root, name)))).flat();
  const selected = files.filter(name => name === 'data-version.json' || allowed(name));
  return Object.fromEntries(await Promise.all(selected.map(async name => [name, await readFile(await ownedPath(root, name, { existing: true }))])));
}

async function atomicWrite(root, relative, contents) {
  const target = await ownedPath(root, relative);
  const parent = path.posix.dirname(relative);
  if (parent !== '.') {
    await mkdir(await ownedPath(root, parent), { recursive: true, mode: 0o700 });
    await ownedPath(root, parent, { existing: true });
  }
  const temporary = await ownedPath(root, `${relative}.${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, 'wx', 0o600);
    try { await file.writeFile(contents); await file.sync(); } finally { await file.close(); }
    await ownedPath(root, relative);
    await rename(temporary, target);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

async function createBackup(root, from, contents) {
  if (!Number.isSafeInteger(from) || from < 1) throw new TypeError('from must be a positive schema version');
  const parent = await ownedPath(root, 'backups');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  await ownedPath(root, 'backups', { existing: true });
  await chmod(parent, 0o700);
  let timestamp = Date.now();
  let name, relative;
  for (;;) {
    name = `${timestamp++}-v${from}`;
    relative = `backups/${name}`;
    try { await mkdir(await ownedPath(root, relative), { mode: 0o700 }); break; }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  for (const [file, bytes] of Object.entries(contents)) await atomicWrite(root, `${relative}/${file}`, bytes);
  await atomicWrite(root, `${relative}/.mobile-runner-backup.json`, JSON.stringify({ format: 1, from, name }));
  const candidates = (await readdir(parent)).filter(item => /^\d+-v\d+$/.test(item));
  const names = [];
  for (const item of candidates) {
    try {
      const marker = JSON.parse(await readFile(await ownedPath(root, `backups/${item}/.mobile-runner-backup.json`, { existing: true }), 'utf8'));
      if (marker.format === 1 && marker.name === item) names.push(item);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  names.sort((a, b) => {
    if (a === name) return -1;
    if (b === name) return 1;
    const time = item => Number(item.split('-')[0]);
    return time(b) - time(a) || b.localeCompare(a);
  });
  for (const old of names.slice(5)) {
    const target = `backups/${old}`;
    await filesUnder(root, target);
    await rm(await ownedPath(root, target, { existing: true }), { recursive: true });
  }
  return path.join(parent, name);
}

async function resolveLock(root, heldLock) {
  if (!heldLock) return acquireRunnerLock(root);
  const entry = JSON.parse(await readFile(await ownedPath(root, 'runner.lock', { existing: true }), 'utf8'));
  if (typeof heldLock.release !== 'function' || heldLock.pid !== process.pid || entry.pid !== heldLock.pid || entry.startedAt !== heldLock.startedAt) throw new RunnerError('RUNNER_BUSY');
  return heldLock;
}

/** @param {string} root @param {number} from @param {{ lock?: Awaited<ReturnType<typeof acquireRunnerLock>> }} options */
export async function backupConfiguration(root = dataDir, from = 1, { lock: heldLock } = {}) {
  const lock = await resolveLock(root, heldLock);
  try { return await createBackup(root, from, await snapshot(root)); }
  finally { if (!heldLock) await lock.release(); }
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
    let original;
    const written = [];
    try {
      original = await snapshot(root);
      await createBackup(root, before.schemaVersion, original);
      const input = Object.fromEntries(Object.entries(original).filter(([name]) => allowed(name)).map(([name, bytes]) => [name, Buffer.from(bytes)]));
      const result = before.schemaVersion < targetSchema ? await migrate1to2(input) : input;
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw new TypeError('Migration must return a file map');
      for (const [name, bytes] of Object.entries(result)) {
        if (!allowed(name) || name.split('/').some(part => part === '.' || part === '..' || !part) || !(typeof bytes === 'string' || Buffer.isBuffer(bytes))) throw new TypeError(`Invalid migration file: ${name}`);
      }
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
        for (const name of written.reverse()) {
          if (original[name]) await atomicWrite(root, name, original[name]);
          else await unlink(await ownedPath(root, name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
        }
      } catch (rollbackError) { throw new RunnerError('DATA_MIGRATION_FAILED', { cause, rollbackError }); }
      throw new RunnerError('DATA_MIGRATION_FAILED', { cause });
    }
  } finally { if (!heldLock) await lock.release(); }
}
