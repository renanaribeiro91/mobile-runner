import path from 'node:path';
import { flowCheck } from '../../../../contexts/devices/application/session/flow/flow-check.mjs';
import { addCheck } from '../../../../contexts/observation/infrastructure/checks/check-store.mjs';
import { readSession } from '../../../../contexts/sessions/application/store/session-store.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** What the agent checked in a session, kept for its report. */
export function createSessionChecks(core) {
  const add = async (sessionId, record) => {
    await addCheck((await readSession(dataDir, sessionId)).root, record);
    await core.notes.agentNote(sessionId, `Conferiu "${record.name}": ${record.got}`, 'check', record.ok ? 'info' : 'warn');
  };
  /** A set of steps becomes one line of the report, with a print of how the screen ended. */
  async function judge(sessionId, name, done, failedRequests) {
    const shot = await core.recordings.evidence.capture(sessionId).catch(() => undefined);
    const record = { name, ...flowCheck(done, { failedRequests }), ms: done.ms, ...(shot ? { proof: `capturas/${path.basename(shot.file)}` } : {}) };
    await add(sessionId, record);
    return record;
  }
  return { add, judge };
}
