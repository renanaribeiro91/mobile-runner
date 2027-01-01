// @ts-check
import { randomUUID } from 'node:crypto';
import { isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { LIVE_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { ownedPath, writePrivate } from '../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { releaseLogStore, sessionLogStore } from '../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { ownerIdentified, probeFolder, recordedPidAlive, probeProcesses, stopProcesses } from '../../infrastructure/session-processes.mjs';
import { listSessions, readSession, writeState } from './session-store.mjs';

/** The reason a session left behind says about its processes, read from the real ones. */
export async function orphanReason(state, sessionRoot, { probe = probeFolder } = {}) {
  if (state.ownsProcesses === false) return 'PROCESS_EXITED';
  const owner = state.processOwner;
  // No identity recorded: nothing running in the session's folder is the only proof that nothing of it runs.
  if (state.schemaVersion !== 3 || !ownerIdentified(owner)) return !(await recordedPidAlive(owner)) && await probe(sessionRoot) === 'GONE' ? 'PROCESS_EXITED' : 'PROCESS_OWNERSHIP_UNVERIFIED';
  return await probeProcesses(owner) === 'GONE' ? 'PROCESS_EXITED' : 'CLEANUP_UNVERIFIED';
}
/**
 * Reads the session's processes now. A session left uncertain (a stop that failed, a restart that could not tell) becomes certain when
 * they are gone: stopped when it was a failed stop, otherwise failed with the exit as its reason. Nothing is signalled.
 */
export async function verifySession(runnerRoot, id, probes) {
  const session = await readSession(runnerRoot, id);
  const { state } = session;
  if (!isUncertain(state) || ![2, 3].includes(state.schemaVersion)) return { id, state: state.state, reason: state.reason, uncertain: isUncertain(state) };
  const reason = await orphanReason(state, session.root, probes);
  if (reason === state.reason) return { id, state: state.state, reason, uncertain: true };
  const exited = reason === 'PROCESS_EXITED';
  const next = { ...state, state: exited && state.state === 'STOP_FAILED' ? 'STOPPED' : state.state, reason: exited && state.state === 'STOP_FAILED' ? undefined : reason,
    updatedAt: new Date().toISOString(), ...(state.schemaVersion === 3 ? { sequence: state.sequence + 1 } : {}) };
  await writeState(session, next);
  return { id, state: next.state, reason: next.reason, uncertain: isUncertain(next) };
}
/** Called by the lock holder at startup: ends what sessions left running, and leaves alone what their record does not identify. */
export async function reconcileOrphanSessions(runnerRoot) {
  const recovered = [];
  for (const state of await listSessions(runnerRoot)) {
    if (![2, 3].includes(state.schemaVersion)) continue;
    const session = await readSession(runnerRoot, state.id);
    if (session.diskSequence !== undefined) {
      // A crash after the receipt and before state.json must not reuse its sequence.
      const temp = await writePrivate(session.root, `state-${randomUUID()}.tmp`, JSON.stringify(session.state));
      await rename(temp, await ownedPath(session.root, 'state.json', { existing: true }));
    }
    if (!LIVE_STATES.has(state.state)) continue;
    // What the record identifies (pid and start time) is this session's and nobody watches it any more: it ends here. Anything else is left alone.
    if (state.ownsProcesses !== false) await stopProcesses(state.processOwner);
    const next = { ...state, state: 'FAILED', readiness: 'UNVERIFIED', appReady: 'UNVERIFIED',
      reason: await orphanReason(state, session.root), updatedAt: new Date().toISOString(),
      ...(state.schemaVersion === 3 ? { sequence: state.sequence + 1 } : {}) };
    await writeState(session, next);
    // The cause goes into the session's logs as an error, so "Ver erros" shows why it stopped.
    await sessionLogStore({ sessionRoot: session.root, sessionId: state.id })
      .append({ channel: 'runner', severity: 'error', message: errorMessages[next.reason] ?? errorMessages.CORE_FAILURE, code: next.reason, ts: next.updatedAt })
      .then(() => releaseLogStore(session.root, state.id)).catch(() => {});
    recovered.push({ id: state.id, state: next.state, reason: next.reason });
  }
  return recovered;
}

/** Whether nothing of an uncertain session runs, read now; nothing is written. */
export async function sessionIsGone(runnerRoot, state, probes) {
  return await orphanReason(state, await ownedPath(runnerRoot, `sessions/${state.id}`, { existing: true }), probes) === 'PROCESS_EXITED';
}
