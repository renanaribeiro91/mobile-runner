import { lstat, realpath, symlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { cloneTree } from '../../files/clone-tree.mjs';
import { projectDirs } from '../key/dependency-key.mjs';
import { linkEntries, memberLinks } from './link-dependencies.mjs';

const existing = (root, name) => ownedPath(root, name, { existing: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });

async function assertFree(destination) {
  try { await lstat(destination); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new RunnerError('RUNNER_BUSY');
}

/** Gives the session its `node_modules`: linked to the installed copy on the web, a copy of its own for a native build, which writes inside it. */
export async function placeModules({ key, root, mode, workspace, installRoot, relativeRoot, install }) {
  const links = [], members = new Map();
  for (const dir of projectDirs(path.resolve(installRoot), path.resolve(workspace), install)) {
    const relative = path.relative(installRoot, dir);
    const modules = await existing(root, path.join('deps', key, relative, 'node_modules'));
    const destination = await ownedPath(root, path.join(relativeRoot, relative, 'node_modules'));
    const cached = await existing(root, path.join('deps', key, relative));
    if (cached) members.set(await realpath(cached), path.dirname(destination));
    if (!modules) continue;
    await assertFree(destination);
    links.push({ modules, destination });
  }
  for (const { modules, destination } of links) {
    if (mode !== 'web') { await cloneTree(modules, destination, { root }); continue; }
    const internal = members.size > 1 ? await memberLinks(modules, destination, members) : [];
    if (internal.length) await linkEntries(modules, destination, internal);
    else await symlink(modules, destination, process.platform === 'win32' ? 'junction' : 'dir');
  }
}
