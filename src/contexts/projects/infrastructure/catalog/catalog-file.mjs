// @ts-check
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { withFileLock } from '../../../../shared/files/locks/toolchain-locks.mjs';
import { COMMIT_SHA, DIGEST } from '../../../../shared/domain/values/state/digests.constants.mjs';

const validSourceGraph = graph => graph === undefined || (
  graph?.connection?.kind === 'local-git' &&
  COMMIT_SHA.test(graph.repository?.sha ?? '') &&
  Array.isArray(graph.repository?.projects) && graph.repository.projects.length > 0 &&
  graph.repository.projects.length <= 32 && graph.repository.projects.every(project =>
    typeof project?.root === 'string' && Array.isArray(project.apps) &&
    project.apps.length > 0 && project.apps.length <= 32 && project.apps.every(app =>
      typeof app?.name === 'string' && typeof app.root === 'string' &&
      (app.evidence === undefined || (Array.isArray(app.evidence) && app.evidence.length <= 32 &&
        app.evidence.every(fact => typeof fact?.path === 'string' &&
          fact.path.length > 0 && !path.posix.isAbsolute(fact.path) &&
          fact.path.split('/').every(part => part && part !== '.' && part !== '..') &&
          DIGEST.test(fact.sha256 ?? ''))))))
);

/** The projects this version understands, and the records it does not: those are kept as they are, never lost on the next write. */
async function openCatalog(root) {
  let catalog;
  try { catalog = JSON.parse(await readFile(path.join(root, 'catalog.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return { usable: [], unread: [] }; throw new RunnerError('MANIFEST_INVALID'); }
  requireCondition(catalog?.schemaVersion === 1 && Array.isArray(catalog.repositories), 'MANIFEST_INVALID');
  const KNOWN = ['id', 'checkoutPath', 'defaultBranch', 'addedAt', 'sourceGraph', 'workingCopy'];
  const usable = [], unread = [];
  // An entry this version cannot read is left out and unknown fields are ignored: the rest of the catalog still works.
  for (const entry of catalog.repositories) {
    const repository = entry && typeof entry === 'object' ? Object.fromEntries(Object.entries(entry).filter(([key]) => KNOWN.includes(key))) : null;
    const valid = repository && validSourceGraph(repository.sourceGraph) && typeof repository.id === 'string' && !usable.some(item => item.id === repository.id) &&
      typeof repository.checkoutPath === 'string' && path.isAbsolute(repository.checkoutPath) &&
      (repository.workingCopy === undefined || (typeof repository.workingCopy === 'string' && path.isAbsolute(repository.workingCopy))) &&
      typeof repository.defaultBranch === 'string' && typeof repository.addedAt === 'string';
    if (valid) usable.push(repository);
    else if (!usable.some(item => item.id === repository?.id)) unread.push(entry);
  }
  return { usable, unread };
}

export const readCatalog = async root => (await openCatalog(root)).usable;

export async function mutateCatalog(root, fn) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  return withFileLock(await ownedPath(root, 'catalog.lock'), async () => {
    const file = await ownedPath(root, 'catalog.json');
    const { usable: entries, unread } = await openCatalog(root);
    const result = await fn(entries);
    const temporary = await ownedPath(root, `catalog-${randomUUID()}.tmp`);
    try {
      const output = await open(temporary, 'wx', 0o600);
      try { await output.writeFile(JSON.stringify({ schemaVersion: 1, repositories: [...entries, ...unread] })); await output.sync(); } finally { await output.close(); }
      await rename(temporary, file);
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    return result;
  });
}
