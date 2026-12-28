import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { failedRequest, filterLogs, isFiltered, summarizeLogs } from '../../../../contexts/observation/application/logs/log-query.mjs';
import { createOriginResolver } from '../../../../contexts/observation/infrastructure/capture/network/source-origin.mjs';
import { eventId } from '../../../../contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { onLogAppended } from '../../../../contexts/observation/infrastructure/logs/storage/store/log-store.mjs';
import { sessionLogStore, setLogMaxBytes } from '../../../../contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { watchSessionLogs } from '../../../../contexts/observation/infrastructure/logs/reading/log-watch.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { getSettings, onSettingsChanged } from '../../../../contexts/settings/infrastructure/preferences/settings.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { LOGS_NOTICE_MS } from './session-logs.constants.mjs';

/** Reading a session's log, and telling the window when it grows. */
export function createSessionLogs(core) {
  const logNotices = new Map();
  const noticeLogs = sessionId => {
    if (logNotices.has(sessionId)) return;
    logNotices.set(sessionId, setTimeout(() => { logNotices.delete(sessionId); core.window.emit('logs.appended', { sessionId }); }, LOGS_NOTICE_MS).unref());
  };
  onLogAppended(noticeLogs);
  // A session started by the CLI is written by another process: the file system tells this core, the same notice and the same window.
  void mkdir(path.join(dataDir, 'sessions'), { recursive: true, mode: 0o700 }).then(() => watchSessionLogs({ sessionsDir: path.join(dataDir, 'sessions'), onChange: noticeLogs, owned: sessionId => core.sessions.isLive(sessionId) })).catch(() => {});
  let logLimitRead = false;
  onSettingsChanged(value => { if (Number.isSafeInteger(value.logMaxBytes)) setLogMaxBytes(value.logMaxBytes); });
  /** The session's events the query keeps, oldest first; an accepted session with no folder yet has none. */
  async function selectLogs(query) {
    const { sessionId, channel, channels, severity, limit } = query;
    // A session this core runs has its folder under the data dir by construction: no need to read its state just to find it.
    const session = core.sessions.isLive(sessionId) ? { root: path.join(dataDir, 'sessions', sessionId) }
      : await readSession(dataDir, sessionId).catch(error => { if (error?.code === 'SESSION_NOT_FOUND' && core.sessions.starting.has(sessionId)) return null; throw error; });
    if (!session) return [];
    // settings.set keeps the limit current afterwards: the file is read once, not on every poll.
    if (!logLimitRead) { setLogMaxBytes((await getSettings()).logMaxBytes); logLimitRead = true; }
    const wanted = channels ?? (channel ? [channel] : undefined);
    // An event id as `since` or `until` is a place in append order, which the store resolves; a time stays a filter.
    const isMark = (/** @type {string | undefined} */ value) => value !== undefined && Number.isNaN(Date.parse(value));
    const marks = { ...(isMark(query.since) ? { after: query.since } : {}), ...(isMark(query.until) ? { until: query.until } : {}) };
    // With a filter, the limit applies to what matches (what an export of the filtered view contains), not to what is stored.
    const events = await sessionLogStore({ sessionRoot: session.root, sessionId, reader: true })
      .query({ channel: wanted?.length === 1 ? wanted[0] : undefined, severity, ...(isFiltered(query) ? {} : { limit }), ...marks });
    return filterLogs(events.map(event => ({ ...event, id: eventId(event) })), { ...query, ...(marks.after ? { since: undefined } : {}), ...(marks.until ? { until: undefined } : {}) });
  }
  async function queryLogs(query) {
    const matches = await selectLogs(query);
    if (!query.limit) return matches;
    // After a mark the agent reads forward: the oldest events after it come first.
    return query.since ? matches.slice(0, query.limit) : matches.slice(-query.limit);
  }
  async function summarizeSessionLogs(query) { return summarizeLogs(await selectLogs({ ...query, limit: undefined })); }
  const origins = new Map();
  /** The agent reads stacks at the code the person wrote: the session's own server serves the source maps. */
  async function withOrigins(sessionId, result) {
    const live = core.sessions.coordinator.get(sessionId);
    const base = live?.serverUrl ?? (live?.port ? `http://127.0.0.1:${live.port}` : undefined);
    if (!base) return result;
    if (!origins.has(sessionId)) origins.set(sessionId, createOriginResolver());
    const resolver = origins.get(sessionId);
    const mapped = async event => event?.detail?.stack?.length ? { ...event, detail: { ...event.detail, stack: await resolver.resolve(event.detail.stack, base) } } : event;
    if (Array.isArray(result)) return Promise.all(result.map(mapped));
    if (result?.initiator?.length) return { ...result, initiator: await resolver.resolve(result.initiator, base) };
    if (result?.consoleErrors) return { ...result, consoleErrors: await Promise.all(result.consoleErrors.map(mapped)) };
    return result;
  }

  /** Does the work and answers what the app told of going wrong meanwhile, with the stacks at the person's code. */
  async function during(sessionId, work) {
    const since = (await queryLogs({ sessionId, limit: 1 }).catch(() => [])).at(-1)?.id;
    const result = await work();
    const events = await selectLogs({ sessionId, since }).catch(() => []);
    const { consoleErrors: errors, failedRequests: requests } = await withOrigins(sessionId, summarizeLogs(events));
    return { result, problems: { errors, requests, failed: events.filter(failedRequest).length } };
  }

  return { during, queryLogs, origins, withOrigins, summarizeSessionLogs };
}
