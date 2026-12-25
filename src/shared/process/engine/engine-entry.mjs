// @ts-check
import { createHash, randomUUID } from 'node:crypto';
import { access, lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../files/raw-fs.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { requireCondition, RunnerError } from '../../domain/errors/errors.mjs';
import { dataDir } from '../../files/paths.mjs';
import { inside, ownedPath, privateDirectory } from '../../files/owned-paths.mjs';

const require = createRequire(import.meta.url);
const MAX_FILES = 100_000;
const MAX_FILE_BYTES = 128 * 1024 * 1024;
const MAX_TREE_BYTES = 1024 ** 3;
const MATERIALIZED = ['src', 'node_modules', 'package.json'];
const hash = value => createHash('sha256').update(value).digest('hex');
const safe = (condition, code, details = {}) => requireCondition(condition, code, details);

function archiveLocation(file) {
  const parts = path.resolve(file).split(path.sep);
  const index = parts.findIndex(part => part.endsWith('.asar'));
  if (index < 0) return null;
  const archive = parts.slice(0, index + 1).join(path.sep) || path.sep;
  const suffix = parts.slice(index + 1);
  safe(suffix.length > 0 && suffix.every(part => part && part !== '.' && part !== '..'), 'ENGINE_ENTRY_INVALID');
  return { archive, suffix: suffix.join(path.sep) };
}

function filesystemForArchive() {
  if (!process.versions.electron) return null;
  try { return require('original-fs'); }
  catch { throw new RunnerError('ENGINE_ARCHIVE_UNAVAILABLE'); }
}

async function physicalArchiveHash(archive, originalFs) {
  const info = await originalFs.promises.lstat(archive);
  safe(info.isFile() && !info.isSymbolicLink() && info.nlink === 1 && info.size <= MAX_TREE_BYTES, 'ENGINE_ARCHIVE_INVALID');
  const digest = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = originalFs.createReadStream(archive);
    stream.on('data', chunk => digest.update(chunk));
    stream.once('error', reject); stream.once('end', resolve);
  });
  return digest.digest('hex');
}

async function inventory(root) {
  const entries = new Map(); let files = 0; let bytes = 0;
  async function visit(source, relative, ancestors = new Set()) {
    safe(!ancestors.has(source), 'ENGINE_PACKAGE_LINK_INVALID');
    const info = await lstat(source);
    if (info.isSymbolicLink()) {
      const link = await readlink(source);
      safe(!path.isAbsolute(link), 'ENGINE_PACKAGE_LINK_INVALID');
      const resolved = path.resolve(path.dirname(source), link);
      safe(resolved === root || inside(root, resolved), 'ENGINE_PACKAGE_LINK_ESCAPE');
      return visit(resolved, relative, new Set([...ancestors, source]));
    }
    if (info.isDirectory()) {
      entries.set(relative, { type: 'directory' });
      const next = new Set([...ancestors, source]);
      for (const name of (await readdir(source)).sort()) {
        safe(name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\'), 'ENGINE_PACKAGE_PATH_INVALID');
        await visit(path.join(source, name), path.posix.join(relative, name), next);
      }
      return;
    }
    safe(info.isFile() && info.nlink === 1, 'ENGINE_PACKAGE_FILE_INVALID');
    safe(info.size <= MAX_FILE_BYTES && ++files <= MAX_FILES && (bytes += info.size) <= MAX_TREE_BYTES, 'ENGINE_PACKAGE_LIMIT');
    const content = await readFile(source);
    safe(content.length === info.size, 'ENGINE_PACKAGE_CHANGED');
    entries.set(relative, { type: 'file', sha256: hash(content), size: content.length, executable: Boolean(info.mode & 0o111) });
  }
  for (const name of MATERIALIZED) await visit(path.join(root, name), name);
  return entries;
}

function inventoryHash(entries) {
  return hash(JSON.stringify([...entries].sort(([a], [b]) => a.localeCompare(b, 'en'))));
}

async function verifyMaterialized(root, expected) {
  let actual;
  try { actual = await inventory(root); }
  catch (error) {
    if (error instanceof RunnerError) throw error;
    throw new RunnerError('ENGINE_CACHE_TAMPERED');
  }
  safe(inventoryHash(actual) === inventoryHash(expected), 'ENGINE_CACHE_TAMPERED');
}

async function copyInventory(sourceRoot, destinationRoot, expected) {
  for (const [relative, item] of [...expected].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
    const target = path.join(destinationRoot, ...relative.split('/'));
    if (item.type === 'directory') {
      await mkdir(target, { recursive: true, mode: 0o700 });
      continue;
    }
    const source = path.join(sourceRoot, ...relative.split('/'));
    const content = await readFile(source);
    safe(content.length === item.size && hash(content) === item.sha256, 'ENGINE_PACKAGE_CHANGED');
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(target, content, { flag: 'wx', mode: item.executable ? 0o700 : 0o600 });
  }
}

async function materialize(sourceRoot, packageHash, suffix, root) {
  safe(path.isAbsolute(root), 'RUNNER_OWNERSHIP_REQUIRED');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const canonicalData = await realpath(dataDir);
  const canonicalRoot = await realpath(root);
  safe((canonicalRoot === canonicalData || inside(canonicalData, canonicalRoot)) && canonicalRoot === path.resolve(root), 'RUNNER_OWNERSHIP_REQUIRED');
  const runtime = await privateDirectory(canonicalRoot, 'runtime');
  const expected = await inventory(sourceRoot);
  for (const required of MATERIALIZED) safe(expected.has(required), 'ENGINE_PACKAGE_INCOMPLETE');
  const sourceHash = packageHash ?? inventoryHash(expected);
  const destination = path.join(runtime, sourceHash);
  let cacheExists = true;
  try { await lstat(destination); } catch (error) { if (error.code === 'ENOENT') cacheExists = false; else throw error; }
  if (cacheExists) {
    await ownedPath(canonicalRoot, `runtime/${sourceHash}`, { existing: true });
    await verifyMaterialized(destination, expected);
  } else {
    const staging = await mkdtemp(path.join(runtime, `.stage-${randomUUID()}-`));
    try {
      await copyInventory(sourceRoot, staging, expected);
      await verifyMaterialized(staging, expected);
      try { await rename(staging, destination); }
      catch (error) {
        if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
        await verifyMaterialized(destination, expected);
      }
    } finally { await rm(staging, { recursive: true, force: true }); }
  }
  const result = path.resolve(destination, suffix);
  safe(inside(destination, result), 'ENGINE_ENTRY_INVALID');
  const resolved = await realpath(result).catch(() => { throw new RunnerError('ENGINE_ENTRY_MISSING'); });
  safe(inside(destination, resolved), 'ENGINE_ENTRY_INVALID');
  await access(resolved);
  return resolved;
}

/** Resolve a forkable engine module, copying ASAR-backed code to immutable dataDir storage. */
export async function resolveEngineEntry(entryUrl, { root = dataDir } = {}) {
  let entry;
  try { entry = entryUrl instanceof URL ? fileURLToPath(entryUrl) : fileURLToPath(new URL(entryUrl)); }
  catch { throw new RunnerError('ENGINE_ENTRY_INVALID'); }
  const location = archiveLocation(entry);
  if (!location) {
    const resolved = await realpath(entry).catch(() => { throw new RunnerError('ENGINE_ENTRY_MISSING'); });
    const info = await lstat(resolved);
    safe(info.isFile() && !info.isSymbolicLink(), 'ENGINE_ENTRY_INVALID');
    return resolved;
  }

  const info = await lstat(location.archive).catch(() => { throw new RunnerError('ENGINE_ARCHIVE_UNAVAILABLE'); });
  let sourceRoot; let packageHash;
  if (info.isDirectory()) {
    // Directory-backed ASAR fixture; production Electron archives are physical files.
    sourceRoot = await realpath(location.archive);
  } else {
    const originalFs = filesystemForArchive();
    safe(originalFs && info.isFile() && !info.isSymbolicLink(), 'ENGINE_ARCHIVE_INVALID');
    packageHash = await physicalArchiveHash(location.archive, originalFs);
    sourceRoot = location.archive;
  }
  return materialize(sourceRoot, packageHash, location.suffix, root);
}
