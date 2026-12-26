// @ts-check
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { inside } from '../../../../shared/files/paths/owned-paths.mjs';
import { listRepositories } from '../registration/catalog.mjs';

/** The path Finder may open: something the Runner wrote in its data folder, or a folder the person registered as a project. */
export async function revealablePath(target, { root = dataDir } = {}) {
  requireCondition(typeof target === 'string' && path.isAbsolute(target), 'REVEAL_NOT_ALLOWED');
  const real = await realpath(target).catch(() => null);
  requireCondition(real, 'REVEAL_NOT_ALLOWED');
  const owned = [await realpath(root).catch(() => path.resolve(root))];
  for (const repository of await listRepositories(root)) owned.push(await realpath(repository.checkoutPath).catch(() => repository.checkoutPath));
  requireCondition(owned.some(base => real === base || inside(base, real)), 'REVEAL_NOT_ALLOWED');
  return real;
}
