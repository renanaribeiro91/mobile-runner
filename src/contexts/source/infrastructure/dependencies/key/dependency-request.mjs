import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside, ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { lockfileOf } from './dependency-key.mjs';

function registryUrl(registry) {
  let url;
  try { url = new URL(registry); } catch { throw new RunnerError('CONFIG_INVALID'); }
  requireCondition(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash, 'CONFIG_INVALID');
  return url;
}

/** Everything an install needs, checked before anything is read or written: it only works inside the Runner's own data folder. */
export async function dependencyRequest(workspace, node, registry, { mode, token, corporateCaFile, root, install }) {
  requireCondition(['web', 'native'].includes(mode) && path.isAbsolute(node.nodePath) && path.isAbsolute(node.npmCliPath), 'CONFIG_INVALID');
  const data = path.resolve(root), work = path.resolve(workspace);
  requireCondition(data === path.resolve(dataDir) || inside(path.resolve(dataDir), data), 'CONFIG_INVALID');
  requireCondition(inside(data, work), 'CONFIG_INVALID');
  const installRoot = path.resolve(workspace, install.root ?? '.');
  requireCondition(installRoot === work || inside(data, installRoot), 'CONFIG_INVALID');
  const lockName = lockfileOf(install), relativeRoot = path.relative(root, installRoot);
  await ownedPath(root, relativeRoot, { existing: true });
  await ownedPath(root, path.join(relativeRoot, 'package.json'), { existing: true });
  if (lockName) await ownedPath(root, path.join(relativeRoot, lockName));
  const url = registryUrl(registry);
  requireCondition(token === undefined || (typeof token === 'string' && token.length > 0 && !/[\r\n]/.test(token)), 'CONFIG_INVALID');
  requireCondition(corporateCaFile === undefined || (path.isAbsolute(corporateCaFile) && !/[\r\n]/.test(corporateCaFile)), 'CONFIG_INVALID');
  return { url, installRoot, relativeRoot, lockName };
}
