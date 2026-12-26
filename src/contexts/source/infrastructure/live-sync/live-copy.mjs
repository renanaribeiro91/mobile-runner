import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { inside, ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { appliedByRestart, generatedByBuild, projectPath } from './live-sync-rules.mjs';
import { BASELINE_PATHS } from './live-sync-rules.constants.mjs';
import { CLONE_TIMEOUT_MS } from './live-copy.constants.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const missing = error => { if (error.code !== 'ENOENT') throw error; };

/** A file of the person's folder. Nothing is opened when a folder on the way is a symlink; one that no longer exists means the file is gone too. */
export async function sourceFile(root, relative) {
  const file = path.resolve(root, relative);
  requireCondition(inside(root, file), 'LIVE_PATH_INVALID');
  for (let parent = path.dirname(file); parent !== root; parent = path.dirname(parent)) {
    const info = await lstat(parent).catch(missing);
    requireCondition(!info || (info.isDirectory() && !info.isSymbolicLink()), 'LIVE_SOURCE_SYMLINK');
  }
  return file;
}

/**
 * The session's copy of the person's folder, one path at a time. `beforeWrite` is asked right before anything changes in the session.
 * The same source content is never applied again: applying (the clone and the reads) is itself what the file system reports back as a change.
 */
export async function createLiveCopy({ source, sessionRoot, workspaceDir, excluded, beforeWrite, onChange, onRestartNeeded }) {
  await ownedPath(sessionRoot, workspaceDir, { existing: true });
  const startedAt = Date.now();
  const applied = new Map(), written = new Map(), baseline = new Map(), knownByFolder = new Map();
  const target = relative => ownedPath(sessionRoot, `${workspaceDir}/${projectPath(relative)}`);
  const contentHash = relative => sourceFile(source, relative).then(readFile).then(hash).catch(() => null);
  for (const relative of BASELINE_PATHS) baseline.set(relative, await contentHash(relative));

  function remember(relative) {
    const folder = path.posix.dirname(relative);
    if (!knownByFolder.has(folder)) knownByFolder.set(folder, new Set());
    knownByFolder.get(folder).add(path.posix.basename(relative));
  }

  function forget(relative) {
    const gone = key => key === relative || key.startsWith(`${relative}/`);
    knownByFolder.get(path.posix.dirname(relative))?.delete(path.posix.basename(relative));
    for (const kept of [knownByFolder, applied]) for (const key of [...kept.keys()]) if (gone(key)) kept.delete(key);
  }

  /** What the project's steps rewrote in the workspace (an environment file filled from the variables, a package.json they touched) is theirs, not an edit by the person, and the folder's copy never replaces it. */
  async function rewrittenBySetup(relative) {
    try {
      const file = await target(relative), info = await lstat(file);
      if (!info.isFile()) return false;
      const last = written.get(relative);
      return last === undefined ? info.mtimeMs > startedAt : hash(await readFile(file)) !== last;
    } catch { return false; }
  }

  async function replace(from, to) {
    const next = await ownedPath(sessionRoot, `${path.relative(sessionRoot, to)}.live-${randomUUID()}`);
    try {
      if (process.platform === 'darwin') await exec(await resolveBinary('cp'), ['-c', from, next], { env: { PATH: process.env.PATH ?? '', HOME: sessionRoot }, timeout: CLONE_TIMEOUT_MS, maxBuffer: 1024 });
      else await copyFile(from, next, constants.COPYFILE_FICLONE);
      await beforeWrite();
      await rename(next, to);
    } finally { await rm(next, { force: true }); }
  }

  async function askRestart(relative) {
    // Edits the folder already had when the session began are not changes, and neither is an event that leaves the content as it was.
    if (baseline.has(relative) && baseline.get(relative) === await contentHash(relative)) return;
    await beforeWrite();
    await onRestartNeeded(relative);
  }

  async function removeCopy(relative) {
    await beforeWrite();
    await rm(await target(relative), { force: true, recursive: true });
    forget(relative);
    await onChange({ relative, kind: 'removed' });
  }

  async function copyFolder(relative, from) {
    await mkdir(await target(relative), { recursive: true, mode: 0o700 });
    await target(relative);
    for (const name of await readdir(from)) await apply(`${relative}/${name}`);
  }

  async function copyOne(relative, from) {
    await mkdir(path.dirname(await target(relative)), { recursive: true, mode: 0o700 });
    // Asked again now that the folder exists: a symlink or hardlink already there must not redirect the write.
    const to = await target(relative);
    if (applied.get(relative) === hash(await readFile(from))) return;
    await replace(from, to);
    const info = await lstat(to);
    requireCondition(info.isFile() && info.nlink === 1 && !info.isSymbolicLink(), 'LIVE_DESTINATION_UNSAFE');
    const [sourceHash, copyHash] = (await Promise.all([readFile(from), readFile(to)])).map(hash);
    requireCondition(sourceHash === copyHash, 'LIVE_HASH_MISMATCH');
    applied.set(relative, sourceHash);
    written.set(relative, copyHash);
    remember(relative);
    await onChange({ relative, kind: 'updated' });
  }

  async function apply(path) {
    const relative = projectPath(path);
    if (excluded(relative) || (!generatedByBuild(relative) && await rewrittenBySetup(relative))) return;
    if (appliedByRestart(relative)) { await askRestart(relative); return; }
    const from = await sourceFile(source, relative);
    const info = await lstat(from).catch(missing);
    if (!info) return removeCopy(relative);
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) throw new RunnerError('LIVE_SOURCE_SYMLINK');
    if (info.isDirectory()) return copyFolder(relative, from);
    requireCondition(info.isFile(), 'LIVE_SOURCE_TYPE_UNSUPPORTED');
    return copyOne(relative, from);
  }

  /** A link that was there before the session began: nobody edited it. */
  async function linkedBefore(relative) {
    const info = await lstat(await sourceFile(source, relative)).catch(missing);
    return Boolean(info?.isSymbolicLink() && info.ctimeMs < startedAt);
  }

  /** What entered or left a folder since it was last looked at. */
  async function changedIn(folder) {
    if (folder === '.' || excluded(folder)) return [];
    const names = new Set(await readdir(path.dirname(await sourceFile(source, `${folder}/_`))).catch(missing) ?? []);
    const known = knownByFolder.get(folder) ?? new Set();
    return [...[...known].filter(name => !names.has(name)), ...[...names].filter(name => !known.has(name))].map(name => `${folder}/${name}`);
  }

  return { apply, linkedBefore, changedIn };
}
