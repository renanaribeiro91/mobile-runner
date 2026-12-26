import { isActive as isActiveInstall } from '../../../contexts/installs/domain/install-operation.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { ESTIMATE_TTL_MS } from './disk-upkeep.constants.mjs';

/** What the Runner keeps on disk: estimates and the automatic cleanup. */
export function createDiskUpkeep(core) {
  const sortedKey = list => [...list].sort().join(',');
  const cleanAutomatically = () => import('../../../contexts/housekeeping/application/cache/auto-clean.mjs').then(({ autoClean }) => autoClean({ root: dataDir }));
  // A session that is no longer live gives its device back: the helper agent on it stops with the session, however the session ended.
  // An estimate is read once for a few seconds and asked again by whoever needs it: the screen measures every group, and a session change makes all of them stale.
  const estimates = new Map();
  /** An app install or a tool install is running: the toolchain folders and the leftovers are in use. */
  const installWorking = async () => core.tools.installations.size > 0 || (await core.sessions.installer.list()).some(operation => isActiveInstall(operation));
  const estimateCache = groups => {
    const key = JSON.stringify(groups ?? null), hit = estimates.get(key);
    if (hit && Date.now() - hit.at < ESTIMATE_TTL_MS) return hit.result;
    const result = import('../../../contexts/housekeeping/application/cache/cache-prune.mjs').then(({ pruneCache }) => pruneCache({ groups, dryRun: true, working: installWorking }));
    estimates.set(key, { at: Date.now(), result });
    result.catch(() => estimates.delete(key));
    return result;
  };

  return { estimates, cleanAutomatically, sortedKey, installWorking, estimateCache };
}
