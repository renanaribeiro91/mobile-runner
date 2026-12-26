// @ts-check
import { hasEnded, isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';
import { releaseLogStore } from '../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { listSessions } from '../../../sessions/application/store/session-store.mjs';
import { verifySession } from '../../../sessions/application/store/session-recovery.mjs';

/**
 * Deletes ended sessions the person chose, folder and logs. A session the Runner could not confirm stopped is read again first; one that still may
 * own a process, or is running, stays, each with its `reason` (`UNCERTAIN` or `LIVE`). Saved captures and app binaries are not session data and stay.
 */
export async function removeSessions({ root = dataDir, sessionIds, verify = verifySession }) {
  const chosen = new Set(sessionIds);
  const result = { removed: [], kept: [] };
  for (let session of await listSessions(root)) {
    if (!chosen.has(session.id)) continue;
    if (isUncertain(session)) {
      await verify(root, session.id).catch(() => {});
      session = (await listSessions(root)).find(item => item.id === session.id) ?? session;
    }
    if (!hasEnded(session)) { result.kept.push({ id: session.id, reason: isUncertain(session) ? 'UNCERTAIN' : 'LIVE' }); continue; }
    const sessionRoot = await ownedPath(root, `sessions/${session.id}`, { existing: true });
    await releaseLogStore(sessionRoot, session.id);
    await removeTree(sessionRoot);
    result.removed.push(session.id);
  }
  return result;
}
