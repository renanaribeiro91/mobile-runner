// How far an installer's download got, seen from the folders it downloads into.
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';

const treeBytes = async (directory, keep = () => true) => {
  let total = 0;
  try {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) total += await treeBytes(file, keep);
      else if (keep(entry.name)) total += (await lstat(file).catch(() => null))?.size ?? 0;
    }
  } catch { /* the folder is not there yet */ }
  return total;
};

/** Only the downloaded archives of a folder (older sdkmanager downloads into `.temp`, where the unzipped copy lives too and must not count twice). */
const archiveBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder, name => /\.zip$/i.test(name))))).reduce((sum, bytes) => sum + bytes, 0);

/** The bytes in the folder(s) a tool downloads into: sdkmanager uses `.sdk`, `.downloadIntermediates` and `.temp` under the SDK, depending on the step and the version. @param {string | string[]} folders */
const watchedBytes = async folders => (await Promise.all([folders].flat().map(folder => treeBytes(folder)))).reduce((sum, bytes) => sum + bytes, 0);

/**
 * Looks at the `watch` folders every `pollMs` and tells `onBytes` how much arrived since the start; `onAlive` hears that something changed, even where it
 * does not count as progress (`activity`). Returns how to stop.
 */
export async function watchDownload({ watch, activity, totalBytes, pollMs, onBytes, onAlive }) {
  const baseline = await watchedBytes(watch), archiveBaseline = activity ? await archiveBytes(activity) : 0;
  return () => {
    // A tick is skipped while the previous walk runs, and none lands after the process has ended.
    // A finished download leaves the folder: what it had counts as done, so the total only grows.
    let last = 0, carried = 0, walking = false, ended = false, lastLive = 0, reported = 0;
    const poll = setInterval(async () => {
      if (walking) return;
      walking = true;
      let bytes = Math.max(0, await watchedBytes(watch) - baseline);
      // The download folder shows nothing for this package: an older sdkmanager downloads into `.temp`; only its archives count.
      if (bytes === 0 && activity) bytes = Math.max(0, await archiveBytes(activity) - archiveBaseline);
      // Folders that only show life (an unzipped copy of what was downloaded) never count toward the progress, only against the idle limit.
      const live = activity ? await watchedBytes(activity) : 0;
      walking = false;
      if (ended) return;
      if (live !== lastLive) { lastLive = live; onAlive(); }
      if (bytes < last) carried += last;
      last = bytes;
      const next = totalBytes ? Math.min(carried + bytes, totalBytes) : carried + bytes;
      if (next === reported) return;
      reported = next;
      onBytes(next);
    }, pollMs);
    return () => { ended = true; clearInterval(poll); };
  };
}
