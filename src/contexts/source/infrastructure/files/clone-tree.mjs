// @ts-check
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { createHash } from 'node:crypto';
import { access, cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { SOURCE } from './clone-tree.constants.mjs';

let helper;

async function cloneHelper(root) {
  const name = `clonetree-${createHash('sha256').update(SOURCE).digest('hex').slice(0, 12)}`;
  const target = path.join(root, 'bin', name);
  try { await access(target); return target; } catch { /* built below */ }
  await mkdir(path.join(root, 'bin'), { recursive: true, mode: 0o700 });
  const temporary = `${target}.${process.pid}`;
  await writeFile(`${temporary}.c`, SOURCE, { mode: 0o600 });
  try {
    await exec(await resolveBinary('cc', { extraDirs: ['/usr/bin'] }), ['-O1', '-o', temporary, `${temporary}.c`], { shell: false, timeout: 60000 });
    await rename(temporary, target);
  } finally { await rm(`${temporary}.c`, { force: true }); await rm(temporary, { force: true }); }
  return target;
}

/** Private copy-on-write copy of a directory tree; where one clonefile(2) call is not available it falls back to cloning file by file. */
export async function cloneTree(source, destination, { root = dataDir, platform = process.platform } = {}) {
  if (platform === 'darwin') {
    // A source that does not exist is the real error; neither the helper nor `cp` would say it better.
    await access(source);
    // A failed build stays cached for this run: the compiler is not invoked again for every clone.
    helper ??= cloneHelper(root);
    const built = await helper.catch(() => undefined);
    try {
      if (built) { await exec(built, [source, destination], { shell: false, timeout: 600000 }); return; }
    } catch { /* cloned file by file below */ }
    // `source/.` copies the contents into the destination, so an existing destination never gets the folder nested inside it.
    await mkdir(destination, { recursive: true });
    await exec(await resolveBinary('cp'), ['-c', '-R', `${source}/.`, destination], { shell: false });
    return;
  }
  await cp(source, destination, { recursive: true, errorOnExist: true, force: false });
}
