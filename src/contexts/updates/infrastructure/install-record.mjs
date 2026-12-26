// @ts-check
// `install.json`: where the installed app and its source live.
import { readFile, rename, writeFile } from '../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';

export async function readInstall(root = dataDir) {
  try { return JSON.parse(await readFile(path.join(root, 'install.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw new RunnerError('UPDATE_INSTALL_INVALID'); }
}
export async function writeInstall(root, install) {
  const temporary = path.join(root, `install.json.${process.pid}.tmp`);
  await writeFile(temporary, `${JSON.stringify(install, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path.join(root, 'install.json'));
}
