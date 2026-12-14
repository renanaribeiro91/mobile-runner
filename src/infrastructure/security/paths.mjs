// @ts-check
import { lstat, realpath, mkdir, mkdtemp, open } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireCondition } from '../../domain/errors.mjs';
import { dataDir } from '../paths.mjs';

export function inside(root, target) {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}
const canonicalDataRoot = realpath(dataDir).catch(() => null);
const canonicalProductRoot = realpath(fileURLToPath(new URL('../../../', import.meta.url)));
export async function ownedPath(root, relative, { existing = false } = {}) {
  requireCondition(typeof relative === 'string' && relative.length > 0 && !path.isAbsolute(relative), 'PATH_ESCAPE');
  const canonicalRoot = await realpath(root);
  const dataRoot = await canonicalDataRoot ?? path.resolve(dataDir);
  let productOwned = false;
  if (existing && canonicalRoot !== dataRoot && !inside(dataRoot, canonicalRoot)) {
    const productRoot = await canonicalProductRoot;
    productOwned = canonicalRoot === productRoot || inside(productRoot, canonicalRoot);
  }
  requireCondition(canonicalRoot === dataRoot || inside(dataRoot, canonicalRoot) || productOwned, 'RUNNER_OWNERSHIP_REQUIRED');
  requireCondition(canonicalRoot === path.resolve(root), 'PATH_ESCAPE');
  const target = path.resolve(canonicalRoot, relative);
  requireCondition(inside(canonicalRoot, target), 'PATH_ESCAPE');
  let cursor = canonicalRoot;
  for (const part of path.relative(canonicalRoot, target).split(path.sep)) {
    cursor = path.join(cursor, part);
    try {
      const stat = await lstat(cursor);
      requireCondition(!stat.isSymbolicLink() && (!stat.isFile() || stat.nlink === 1), 'PATH_ESCAPE');
    } catch (error) {
      if (error.code !== 'ENOENT' || existing) throw error;
    }
  }
  return target;
}
export async function privateDirectory(root, relative) {
  const target = await ownedPath(root, relative);
  await mkdir(target, { recursive: true, mode: 0o700 });
  await ownedPath(root, relative, { existing: true });
  return target;
}
/** A fresh private folder under `<root>/tmp`, for short-lived files; the caller removes it. */
export async function scratchDirectory(root, prefix) {
  return mkdtemp(path.join(await privateDirectory(root, 'tmp'), prefix));
}
export async function writePrivate(root, relative, contents) {
  const target = await ownedPath(root, relative);
  const handle = await open(target, 'wx', 0o600);
  try { await handle.writeFile(contents); await handle.sync(); }
  finally { await handle.close(); }
  return target;
}
