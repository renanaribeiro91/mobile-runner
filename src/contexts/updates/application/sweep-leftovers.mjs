// @ts-check
// What updates leave behind on disk.
import { lstat, readdir, rm } from '../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { sizeOf } from '../../../shared/files/disk/disk-size.mjs';
import { readInstall } from '../infrastructure/install-record.mjs';
import { isApplying } from './apply-update.mjs';
import { LEFTOVER } from '../infrastructure/updates.constants.mjs';

/** Tells which names in `previous/` an update left: bundles set aside (`.discard-*`, `.swap`) and the copy older versions kept under the app's own name. */
export async function leftoverMatcher(root = dataDir) {
  const appPath = (await readInstall(root).catch(() => null))?.appPath;
  return name => LEFTOVER.test(name) || (Boolean(appPath) && name === path.basename(appPath));
}

/** What an update left: the hidden bundles beside the installed app (`.Name.app.swap`, `.Name.app.*.discard-*`) and everything older versions left in `previous/`. */
async function leftovers(root) {
  const appPath = (await readInstall(root).catch(() => null))?.appPath, previous = path.join(root, 'previous'), matches = await leftoverMatcher(root);
  const found = (await readdir(previous).catch(() => [])).filter(matches).map(name => ({ name, target: path.join(previous, name) }));
  if (!appPath) return found;
  const prefix = `.${path.basename(appPath)}.`, folder = path.dirname(appPath);
  return [...found, ...(await readdir(folder).catch(() => [])).filter(name => name.startsWith(prefix) && LEFTOVER.test(name)).map(name => ({ name, target: path.join(folder, name) }))];
}

/** Removes what an update left (see leftovers). What the system refuses to remove comes back with its error code. Entries younger than `minAgeMs` are skipped: an update may still be using them. */
export async function sweepPrevious({ root = dataDir, dryRun = false, minAgeMs = 0, remove = rm } = {}) {
  const result = { bytes: 0, leftBytes: 0, left: [] };
  // A rename keeps the bundle's old mtime: during a swap the age check cannot tell the parked app from a leftover.
  if (isApplying()) return result;
  for (const { name, target } of await leftovers(root)) {
    // The app parked beside the installed one (`.Name.app.swap`) is never swept: an update may park the running app there at any moment.
    // The next update renames it to a `.discard-*`. A `.swap` left in `previous/` by older versions is no longer used and goes.
    if (name.startsWith('.') && name.endsWith('.swap')) continue;
    const found = await lstat(target).catch(() => null);
    if (!found || (minAgeMs > 0 && Date.now() - found.mtimeMs < minAgeMs)) continue;
    const bytes = await sizeOf(target);
    if (dryRun) { result.bytes += bytes; continue; }
    try { await remove(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); result.bytes += bytes; }
    catch (error) { result.leftBytes += await sizeOf(target); result.left.push({ name, code: error.code ?? 'UNKNOWN' }); }
  }
  return result;
}
