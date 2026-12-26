import { lstat, open, readFile, realpath, unlink } from 'node:fs/promises';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../shared/files/paths/owned-paths.mjs';
import { MAX_BYTES } from './project-file.constants.mjs';

/** The absolute path of a file inside the person's project folder, refusing any symlink on the way. */
async function insideProject(root, relative) {
  requireCondition(typeof relative === 'string' && relative.length > 0 && !path.isAbsolute(relative), 'PATH_ESCAPE');
  const canonical = await realpath(root);
  const target = path.resolve(canonical, relative);
  requireCondition(inside(canonical, target), 'PATH_ESCAPE');
  let cursor = canonical;
  for (const part of path.relative(canonical, target).split(path.sep)) {
    cursor = path.join(cursor, part);
    try { requireCondition(!(await lstat(cursor)).isSymbolicLink(), 'PATH_ESCAPE'); }
    catch (error) { if (error.code === 'ENOENT') break; throw error; }
  }
  return target;
}

/** Text of a regular file of the project folder as it is on disk now; null when it does not exist. */
export async function readProjectFile(root, relative) {
  const target = await insideProject(root, relative);
  let info;
  try { info = await lstat(target); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  requireCondition(info.isFile() && info.size <= MAX_BYTES, 'CONTRACT_DRIFT');
  return readFile(target, 'utf8');
}

/** Replaces one file of the project folder in a single step (temporary file, then rename); nothing else is touched. */
export async function writeProjectFile(root, relative, text) {
  const target = await insideProject(root, relative);
  const mode = await lstat(target).then(info => info.mode & 0o777, () => 0o644);
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    const handle = await open(temporary, 'wx', mode);
    try { await handle.writeFile(text); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, target);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return target;
}
