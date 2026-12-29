// @ts-check
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { HELD } from '../../../../../shared/files/content/raw-fs.constants.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { swapInFolder } from '../common/archive/owned-folder.mjs';

/** The version of `name` in this folder by the record sdkmanager keeps, which is how it finds a package whatever the folder is called; null without that record. @param {string} folder @param {string} name */
async function recorded(folder, name) {
  const record = await readFile(path.join(folder, 'package.xml'), 'utf8').catch(() => '');
  if (!record.includes(`<localPackage path="${name}"`)) return null;
  const revision = /<revision>([\s\S]*?)<\/revision>/.exec(record)?.[1] ?? '';
  return { folder, version: [...revision.matchAll(/>(\d+)</g)].map(match => match[1]).join('.') };
}

/**
 * Makes sure `name` is in the folder every tool looks in. Where that folder has no record (copied by hand), sdkmanager installs into another folder that has it
 * (`emulator-backup`) or into a new one (`emulator-2`), and the old version would stay in use: the newest one recorded takes its place.
 * @param {string} sdk @param {'platform-tools' | 'emulator'} name
 */
export async function settleSdkPackage(sdk, name) {
  const home = path.join(sdk, name);
  if (await recorded(home, name)) return;
  const folders = (await readdir(sdk, { withFileTypes: true })).filter(entry => entry.isDirectory() && entry.name !== name && !entry.name.startsWith('.'));
  const found = (await Promise.all(folders.map(entry => recorded(path.join(sdk, entry.name), name)))).flatMap(item => item ?? [])
    .sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  requireCondition(found.length, 'TOOLCHAIN_INSTALL_FAILED');
  try { await swapInFolder(found[0].folder, home); }
  // Windows does not let go of the folder of a program that is open.
  catch (error) { throw process.platform === 'win32' && HELD.has(/** @type {any} */ (error).code) ? new RunnerError('TOOL_IS_OPEN') : error; }
}
