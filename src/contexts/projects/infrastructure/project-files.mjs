import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { FILE_LIMIT } from './project-files.constants.mjs';

/** The project's own small text files, read from the folder: only regular files inside the checkout, never through a symlink or FIFO. */
export async function projectFiles(checkoutPath, packageRoot = '.') {
  const checkout = await realpath(checkoutPath);
  async function read(name, base) {
    try {
      const file = path.join(base, name), info = await lstat(file);
      if (!info.isFile() || info.size > FILE_LIMIT) return null;
      const real = await realpath(file);
      return real.startsWith(checkout + path.sep) ? await readFile(real, 'utf8') : null;
    } catch { return null; }
  }
  return { packageText: name => read(name, path.join(checkout, packageRoot)), checkoutText: name => read(name, checkout),
    list: async folder => (await readdir(path.join(checkout, folder)).catch(() => [])).map(name => `${folder}/${name}`) };
}
