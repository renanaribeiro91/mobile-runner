import { listSessions } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** What the Runner keeps on disk: measured, shown and removed. */
export const diskCommands = core => ({
  'session.remove': async (payload, { by }) => {
    if (by === 'agent') {
      const known = await listSessions(dataDir);
      const sessions = await Promise.all(payload.sessionIds.map(async id => { const item = known.find(session => session.id === id); return item?.repositoryId ? `${await core.projects.projectName(item.repositoryId)} (${item.platform})` : id; }));
      core.window.actionApprovals.require(`remove_sessions:${core.disk.sortedKey(payload.sessionIds)}`, payload.confirm, { op: 'remove_sessions', count: payload.sessionIds.length, sessions: sessions.slice(0, 8) });
    }
    return core.sessions.removeSessionRecords(payload.sessionIds);
  },
  'cache.prune': async (payload, { by }) => {
    if (by === 'agent') core.window.actionApprovals.require(`cache_prune:${core.disk.sortedKey(payload.groups)}`, payload.confirm, { op: 'cache_prune', groups: payload.groups });
    core.disk.estimates.clear(); return (await import('../../../../contexts/housekeeping/application/cache/cache-prune.mjs')).pruneCache({ groups: payload.groups, working: core.disk.installWorking, removeRecords: core.sessions.removeSessionRecords }); },
  'cache.estimate': payload => core.disk.estimateCache(payload.groups),
  'files.reveal': async payload => ({ path: await (await import('../../../../contexts/projects/application/execution/reveal-path.mjs')).revealablePath(payload.path) }),
});
