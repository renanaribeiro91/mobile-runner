// @ts-check
import { mkdir } from 'node:fs/promises';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';
import { createWorkingCopy } from '../../../source/infrastructure/git/working-copy/working-copy.mjs';
import { mutateCatalog, readCatalog } from '../../infrastructure/catalog/catalog-file.mjs';
import { findRepository } from './catalog.mjs';

/**
 * Live Reload without touching the read-only consumer checkout: registers an editable working copy
 * under dataDir. The catalog id stays the same, so manifest, profiles and secrets are unchanged.
 */
export async function registerWorkingCopy(id, root = dataDir, branch = undefined) {
  const entry = await findRepository(root, id);
  requireCondition(!entry.workingCopy, 'WORKING_COPY_ALREADY_REGISTERED');
  await mkdir(await ownedPath(root, 'working-copies'), { recursive: true, mode: 0o700 });
  const target = await ownedPath(root, `working-copies/${id}`);
  await createWorkingCopy({ source: entry.checkoutPath, target, branch: branch ?? entry.defaultBranch });
  return mutateCatalog(root, entries => {
    entries.find(item => item.id === id).workingCopy = target;
    return { id, workingCopy: target };
  });
}

/** The ids of the registered projects, read from the catalog alone. */
export async function listRegisteredIds(root = dataDir) {
  return (await readCatalog(root)).map(entry => entry.id);
}

/** The registered Live Reload copies, read from the catalog alone (no manifests, no checkout reads). */
export async function listWorkingCopies(root = dataDir) {
  return (await readCatalog(root)).filter(entry => entry.workingCopy);
}

/** Deletes the Live Reload copy and forgets it: the next run with Live Reload uses the project's own folder again. */
export async function removeWorkingCopy(id, root = dataDir) {
  return mutateCatalog(root, async entries => {
    const entry = entries.find(item => item.id === id);
    if (!entry?.workingCopy) return { id, removed: false };
    await removeTree(await ownedPath(root, `working-copies/${id}`));
    delete entry.workingCopy;
    return { id, removed: true };
  });
}
