import { exportBody, readRequest } from '../../../../contexts/observation/infrastructure/logs/storage/requests/request-store.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** What a session wrote: its log, its requests and what the agents spent on it. */
export const logsCommands = core => ({
  'logs.query': payload => core.logs.queryLogs(payload),
  'logs.summary': payload => core.logs.summarizeSessionLogs(payload),
  'session.usage': payload => core.usage.usage(payload.sessionId),
  'session.request': async payload => await readRequest((await readSession(dataDir, payload.sessionId)).root, payload.id),
  'session.requestExport': async payload => { await exportBody((await readSession(dataDir, payload.sessionId)).root, payload.id, payload.part, payload.path); },
});
