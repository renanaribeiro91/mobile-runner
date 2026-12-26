// @ts-check
import path from 'node:path';
import { mkdirSync, realpathSync } from 'node:fs';

/** Chromium profiles and cache follow the same owner-controlled data root as sessions and secrets: ordinary folders, never a shortcut to another place. */
export function prepareDataFolder(/** @type {string} */ dataDir) {
  if (!path.isAbsolute(dataDir)) throw new Error('DATA_DIR_INVALID');
  const electronData = path.join(dataDir, 'electron');
  const sessionData = path.join(electronData, 'sessions');
  for (const directory of [dataDir, electronData, sessionData]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (realpathSync(directory) !== path.resolve(directory)) throw new Error('DATA_DIR_INVALID');
  }
  return { electronData, sessionData };
}
