// @ts-check
import { realpath, writeFile } from 'node:fs/promises';
import { inside } from '../../../../../shared/files/paths/owned-paths.mjs';

/** Writes the files of the session's copy, all or none: one that is a link to somewhere else may be the person's own file. @param {string} work @param {[string, string][]} files @returns {Promise<boolean>} whether they were written */
export async function writeInCopy(work, files) {
  const root = await realpath(work);
  for (const [file] of files) if (!inside(root, await realpath(file))) return false;
  for (const [file, text] of files) await writeFile(file, text);
  return true;
}
