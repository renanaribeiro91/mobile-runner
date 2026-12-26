// @ts-check
import { randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { ownedPath } from '../paths/owned-paths.mjs';
import { RunnerError } from '../../domain/errors/errors.mjs';

export const busy = () => new RunnerError('RUNNER_BUSY');

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.isFile() && b.isFile() && a.nlink === 1 && b.nlink === 1;
}

export async function inspect(file) {
  let stat;
  try { stat = await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (stat.isSymbolicLink()) throw new RunnerError('PATH_ESCAPE');
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) throw busy();
  let raw;
  try { raw = await readFile(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  let entry;
  try { entry = JSON.parse(raw); } catch { throw busy(); }
  if (!Number.isSafeInteger(entry?.pid) || entry.pid <= 0 || typeof entry.startedAt !== 'string' || !entry.startedAt) throw busy();
  return { stat, raw, entry };
}

export async function removeOwned(file, receipt) {
  const current = await inspect(file);
  if (!current) return;
  if (!sameFile(receipt.stat, current.stat) || current.raw !== receipt.raw) throw busy();
  await unlink(file);
}

export async function publish(root, filename, entry) {
  // The basename is internal and fixed. Validate the root through the temporary
  // path; ownedPath on a published lock would reject its transient second link.
  const target = path.join(root, filename);
  const temporary = await ownedPath(root, `runner-${randomUUID()}.tmp`);
  const raw = JSON.stringify(entry);
  const handle = await open(temporary, 'wx', 0o600);
  let stat;
  try {
    await handle.writeFile(raw);
    await handle.sync();
    stat = await handle.stat();
    await link(temporary, target); // A contender never observes a partially written lock.
  } finally {
    await handle.close();
    await unlink(temporary);
  }
  return { stat: { ...stat, isFile: () => true }, raw };
}
