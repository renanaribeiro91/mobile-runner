// @ts-check
// Moving and setting aside whole `.app` bundles, without macOS listing the copies as installed apps.
import { exec } from '../../../shared/process/execution/child/child.mjs';
import { cp, lstat, rename, rm } from '../../../shared/files/content/raw-fs.mjs';
import { LSREGISTER } from './updates.constants.mjs';

export async function move(from, to) {
  try { await rename(from, to); }
  catch (error) {
    if (error.code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true, verbatimSymlinks: true });
    await rm(from, { recursive: true, force: true });
  }
}
// A kept or prepared bundle is not an installed app: macOS must not list it beside the one in Applications.
export const unlist = app => process.platform === 'darwin' ? exec(LSREGISTER, ['-u', app], { timeout: 30000 }).catch(() => {}) : undefined;
// Deleting a bundle can take minutes (tens of thousands of files, endpoint scanners): it is renamed in place, which is
// instant on any volume, and the core's background cleanup removes it.
let discarded = 0;
export async function discard(target) {
  if (!(await lstat(target).catch(() => null))) return;
  // Two bundles may be set aside in the same millisecond (a stale `.swap`, then the app just parked): the counter keeps the names apart.
  const aside = `${target}.discard-${Date.now()}${String(++discarded).padStart(4, '0')}`;
  await rename(target, aside);
  return aside;
}
