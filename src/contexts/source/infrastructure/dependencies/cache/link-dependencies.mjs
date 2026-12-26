import { copyFile, mkdir, readdir, realpath, stat, symlink } from 'node:fs/promises';
import path from 'node:path';

// A workspace member lives in the cache as its manifest only; links to it must reach the session's own copy.
export async function memberLinks(source, destination, members, found = []) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name), to = path.join(destination, entry.name);
    const member = entry.isSymbolicLink() ? members.get(await realpath(from).catch(() => '')) : undefined;
    if (member) found.push({ from: member, to });
    else if (entry.isDirectory() && entry.name.startsWith('@')) await memberLinks(from, to, members, found);
  }
  return found;
}

// A Windows junction only points at folders: a file entry is copied.
export async function linkEntries(source, destination, links, platform = process.platform) {
  await mkdir(destination, { mode: 0o700 });
  const redirected = new Map(links.map(link => [link.to, link.from]));
  const visit = async (from, to) => {
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const target = path.join(to, entry.name), origin = path.join(from, entry.name);
      if (entry.isDirectory() && entry.name.startsWith('@') && links.some(link => link.to.startsWith(target + path.sep))) {
        await mkdir(target, { mode: 0o700 }); await visit(origin, target);
      } else if (platform === 'win32' && !(await stat(origin)).isDirectory()) await copyFile(origin, target);
      else await symlink(redirected.get(target) ?? origin, target, platform === 'win32' ? 'junction' : 'dir');
    }
  };
  await visit(source, destination);
}
