import { randomUUID } from 'node:crypto';
import { cp, lstat, mkdir, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../../shared/files/paths/paths.mjs';
import { rename } from '../../../../../../shared/files/content/raw-fs.mjs';

/** A folder the Runner may write: inside `within` (the data folder, or the SDK folder the person already uses and the Runner may change), never beyond it, links included. */
export async function ownedRoot(root, within = dataDir) {
  requireCondition(inside(path.resolve(within), path.resolve(root)), 'TOOLCHAIN_INSTALL_FAILED');
  await mkdir(root, { recursive: true, mode: 0o700 });
  const real = await realpath(root);
  requireCondition(real === path.resolve(root) || (within !== dataDir && inside(await realpath(within), real)), 'TOOLCHAIN_INSTALL_FAILED');
}

/**
 * Puts `source` at `destination` without ever leaving it empty: the new folder is first made next to the destination (a copy when `source` is on another disk, which
 * `rename` cannot cross), the existing one is moved aside, the new one takes its place, and only then is the old one deleted; if the swap fails the old one comes back.
 */
export async function swapInFolder(source, destination, { move = rename, copy = cp } = {}) {
  const staged = `${destination}.new-${randomUUID()}`, aside = `${destination}.old-${randomUUID()}`;
  // A swap cut short (the Runner closed mid-install) leaves `.new-*`/`.old-*` beside the folder; installs are serialized by the lock, so they are stale.
  const prefix = `${path.basename(destination)}.`;
  for (const name of await readdir(path.dirname(destination)).catch(() => [])) {
    if (name.startsWith(prefix) && /\.(?:new|old)-[0-9a-f-]{36}$/.test(name)) await rm(path.join(path.dirname(destination), name), { recursive: true, force: true });
  }
  try {
    try { await move(source, staged); }
    catch (error) { if (error.code !== 'EXDEV') throw error; await copy(source, staged, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }); }
    const existed = await lstat(destination).then(() => true, () => false);
    if (existed) await move(destination, aside);
    try { await move(staged, destination); }
    catch (error) { if (existed) await move(aside, destination).catch(() => {}); throw error; }
    await rm(aside, { recursive: true, force: true });
  } finally { await rm(staged, { recursive: true, force: true }); }
}
