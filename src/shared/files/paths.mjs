// @ts-check
import { readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

export const userDataDir = canonicalPath(path.join(os.homedir(), '.mobile-runner'));
export const dataDir = canonicalPath(process.env.MR_DATA_DIR ?? userDataDir);
// A test run that reached the person's own data folder would fill it with fixtures (git mirrors, sessions): tests name a temporary folder, as `npm test` does.
if (process.env.NODE_TEST_CONTEXT && dataDir === userDataDir) throw new Error('Os testes não usam a pasta de dados do usuário: defina MR_DATA_DIR com uma pasta temporária (npm test já faz isso).');
/** Where the Runner itself is installed: the folder of its package.json. Whoever needs a file of the product starts here, never from its own folder. */
export const productRoot = fileURLToPath(new URL('../../../', import.meta.url)).replace(/[\\/]$/, '');
/** @type {{ version: string, repository?: { url?: string } }} */
export const productPackage = JSON.parse(readFileSync(path.join(productRoot, 'package.json'), 'utf8'));
/** Under the data folder: the program of the app that last configured an agent, for the agent to open it. */
export const APP_PATH_FILE = 'bin/app-path';
