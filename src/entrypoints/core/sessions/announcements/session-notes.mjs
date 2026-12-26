import { sessionLogStore } from '../../../../contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { startLine } from '../../../../contexts/projects/domain/version/version-label.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The lines the Runner and the agent write in a session's log. */
export function createSessionNotes(core) {
  // What the agent changes on a session leaves one `activity` line in its log, through the session's shared store.
  const activityLog = async (sessionId, event) => {
    const { root } = await readSession(dataDir, sessionId);
    if (!core.sessions.isLive(sessionId)) return;
    await sessionLogStore({ sessionRoot: root, sessionId }).append(event);
    // The window outlines what the agent touched on the picture while the line is still news.
    if (event.channel === 'activity') core.window.emit('device.activity', { sessionId, message: event.message, ...event.detail });
  };
  const startNote = async (id, intent) => {
    const [project, options] = await Promise.all([core.projects.projectName(intent.repositoryId), import('../../../../contexts/sessions/application/start/session-options.mjs').then(({ sessionOptions }) => sessionOptions(dataDir, { repositoryId: intent.repositoryId, sourceMode: 'local' })).catch(() => null)]);
    const variant = intent.variant ? options?.contract?.names?.variants?.[intent.variant] ?? intent.variant : undefined;
    return agentNote(id, `Iniciou ${startLine({ ref: intent.ref, project, variant, platform: core.sessions.coordinator.get(id)?.platform, device: core.sessions.coordinator.get(id)?.device?.name })}`, 'start');
  };
  const unlockNote = sessionId => (text, severity) => void agentNote(sessionId, text, 'unlock', severity);
  const agentNote = (sessionId, message, verb, severity = 'info') => activityLog(sessionId, { channel: 'activity', severity, message, ts: new Date().toISOString(), detail: { verb, ...(severity === 'info' ? { ok: true } : {}) } }).catch(() => {});
  // A fact about the session that is neither a change the agent made nor the app's own: it goes to the session log as a warning of the Runner.
  const noticeInSession = (sessionId, code, message, severity = 'warn') => readSession(dataDir, sessionId)
    .then(({ root }) => core.sessions.isLive(sessionId) && sessionLogStore({ sessionRoot: root, sessionId }).append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() })).catch(() => {});

  return { noticeInSession, unlockNote, activityLog, agentNote, startNote };
}
