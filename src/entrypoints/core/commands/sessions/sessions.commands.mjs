import { fixedPortConflict, protectedPortOwner, stopPortOwner } from '../../../../contexts/sessions/application/stop/port-conflict.mjs';
import { publicSession } from '../../../../contexts/sessions/application/view/public-session.mjs';
import { listSessions, readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { verifySession } from '../../../../contexts/sessions/application/store/session-recovery.mjs';
import { withLinkUsers } from '../../../../contexts/sessions/application/links/session-links.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isRunning, isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { portOwner } from '../../../../shared/process/ports/port-listeners.mjs';

/** The sessions: planned, started, listed, shared and stopped. */
export const sessionsCommands = core => ({
  'session.match': async payload => ({ running: await (await import('../../../../contexts/sessions/application/start/identical-session.mjs')).findIdenticalSession(dataDir, payload, core.sessions.identityContext()).catch(() => null) }),
  'session.plan': payload => core.sessions.planSessionIntent(payload),
  'session.verify': async payload => {
    if (isUncertain(core.sessions.coordinator.get(payload.sessionId) ?? {})) await core.sessions.coordinator.verify(payload.sessionId);
    const result = await verifySession(dataDir, payload.sessionId);
    core.sessions.emitSession(result);
    return result;
  },
  'session.rerun': async (payload, { by }) => {
    // Same choices as the finished session, through a fresh plan: nothing stale is reused.
    const { state } = await readSession(dataDir, payload.sessionId);
    if (!state?.intent) throw new RunnerError('RERUN_UNAVAILABLE');
    const plan = await core.sessions.planSessionIntent(state.intent);
    return plan.status === 'READY' ? { started: await core.sessions.startSession(state.intent, plan.planDigest, by) }
      : { started: null, status: plan.status, blockers: [...new Set(plan.items.filter(item => !['ok', 'warn'].includes(item.status)).map(item => item.message).filter(Boolean))].slice(0, 5) };
  },
  'session.start': (payload, { by }) => core.sessions.startSession(payload.intent, payload.planDigest, by),
  'session.list': async () => {
    // The saved counters date from when the app opened; the live route knows what the device asked since.
    const stored = (await listSessions(dataDir)).filter(session => !session.install).map(session => publicSession({ ...session, ...Object.fromEntries(['deviceRequests', 'deviceLastRequestAt', 'remoteRequests'].map(key => [key, core.sessions.coordinator.get(session.id)?.[key] ?? session[key]])) }));
    return [...[...core.sessions.starting.values()].filter(accepted => !stored.some(session => session.id === accepted.id)), ...withLinkUsers(stored)];
  },
  'session.share': async (payload, { by }) => {
    const { sessionId, enabled } = payload;
    const isUp = () => isRunning(core.sessions.coordinator.get(sessionId));
    if (!enabled) { await core.sessions.shares.stop(sessionId); return { sessionId, enabled }; }
    if (by === 'agent') requireCondition(isUp(), 'SESSION_NOT_LIVE');
    if (by === 'agent') core.window.actionApprovals.require(`share_session:${sessionId}`, payload.confirm, { op: 'share_session', project: await core.projects.projectName(core.sessions.coordinator.get(sessionId)?.repositoryId) });
    return { sessionId, enabled, ...await core.sessions.shares.start(core.sessions.coordinator.get(sessionId), isUp) };
  },
  'process.stopPortOwner': async (payload, { by }) => {
    if (by === 'person') return stopPortOwner(payload.port, payload.pid);
    const owner = await portOwner(payload.port);
    const conflict = owner ? await fixedPortConflict(dataDir, payload.port) : null;
    if (!owner) return { port: payload.port, free: true };
    if (conflict?.action?.kind === 'stop-session') return { port: payload.port, session: conflict.action.sessionId, message: conflict.message };
    if (protectedPortOwner(payload.port, owner)) throw new RunnerError('PORT_OWNER_PROTECTED');
    core.window.actionApprovals.require(`stop_port:${payload.port}:${owner.pid}`, payload.confirm, { op: 'stop_port', port: payload.port, program: owner.name });
    return stopPortOwner(payload.port, owner.pid);
  },
  'session.relink': async payload => {
    await core.sessions.coordinator.relink(payload.sessionId, payload.repositoryId, payload.source, payload.reason);
    const result = publicSession(core.sessions.coordinator.get(payload.sessionId));
    core.sessions.emitSession(result);
    return result;
  },
  'session.stop': payload => core.sessions.stopNow(payload.sessionId, payload.alsoStop),
  'session.appReady': async payload => {
    // Internal: sent by Electron main after its browser probe, never exposed to the renderer.
    const result = publicSession(await core.sessions.coordinator.markAppReady(payload.sessionId, payload));
    core.sessions.emitSession(result);
    return result;
  },
  'session.observe': async payload => {
    // Internal: sent by Electron main from the Runner's browser window, never exposed to the renderer.
    await core.sessions.coordinator.recordObserved(payload.sessionId, payload.events);
    return { recorded: true };
  },
});
