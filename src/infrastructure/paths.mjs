// @ts-check
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Canonical form of a path that may not exist yet: realpath of the deepest existing ancestor plus the rest.
 * Ownership checks compare realpaths, so a data dir under a symlink (/var -> /private/var, redirected
 * home folders on managed Macs) must already be canonical or every owned write fails with PATH_ESCAPE.
 * @param {string} location
 */
export function canonicalPath(location) {
  const absolute = path.resolve(location);
  const rest = [];
  for (let cursor = absolute; ; cursor = path.dirname(cursor)) {
    try { return path.join(realpathSync(cursor), ...rest.reverse()); }
    catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT' || path.dirname(cursor) === cursor) return absolute;
      rest.push(path.basename(cursor));
    }
  }
}

export const dataDir = canonicalPath(process.env.MR_DATA_DIR ?? path.join(os.homedir(), '.mobile-runner'));
