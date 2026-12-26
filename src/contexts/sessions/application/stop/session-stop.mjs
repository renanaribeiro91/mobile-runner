// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { rm } from 'node:fs/promises';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { TERMINAL_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { writePrivate } from '../../../../shared/files/paths/owned-paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';
import { contactSession } from '../../../observation/infrastructure/logs/console/control.mjs';
import { stopProcesses } from '../../infrastructure/session-processes.mjs';
import { orphanReason, verifySession } from '../store/session-recovery.mjs';
import { readSession, transition, writeState } from '../store/session-store.mjs';

export async function stopSession(runnerRoot, id) {
  const session = await readSession(runnerRoot, id);
  if (session.state.schemaVersion >= 2) {
    if (session.state.state === 'STOPPED') return session.state;
    if (isUncertain(session.state)) {
      await stopProcesses(session.state.processOwner);
      const checked = await verifySession(runnerRoot, id);
      requireCondition(!checked.uncertain, 'PROCESS_STOP_FAILED');
      return (await readSession(runnerRoot, id)).state;
    }
    // Failed with nothing of it left running: it is already stopped, whoever asks.
    if (session.state.state === 'FAILED') return session.state;
    try { await contactSession(session, 'stop'); }
    catch {
      // The core that owns the session is gone: what it left is stopped by the identity it recorded, or is already gone.
      await stopProcesses(session.state.processOwner);
      requireCondition(await orphanReason(session.state, session.root) === 'PROCESS_EXITED', 'PROCESS_OWNER_NOT_ATTACHED');
      const next = { ...session.state, state: 'STOPPED', readiness: 'UNVERIFIED', appReady: 'UNVERIFIED', updatedAt: new Date().toISOString(),
        ...(session.state.schemaVersion === 3 ? { sequence: session.state.sequence + 1 } : {}) };
      await writeState(session, next);
      return next;
    }
  } else {
    if (TERMINAL_STATES.has(session.state.state)) return session.state;
    if (session.state.state === 'CREATED') {
      try { await contactSession(session, 'stop'); }
      catch (error) { if (error.code === 'ENOENT') return transition(session, 'STOPPED'); throw error; }
    } else {
      try { await contactSession(session, 'stop'); } catch { requireCondition(false, 'PROCESS_OWNER_NOT_ATTACHED'); }
    }
  }
  // Stop is acknowledged first; wait for teardown and source verification to finish.
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const current = await readSession(runnerRoot, id);
    if (TERMINAL_STATES.has(current.state.state)) return current.state;
    await delay(100);
  }
  requireCondition(false, 'SESSION_STOP_PENDING');
}
export async function cleanupSession(runnerRoot, id) {
  const session = await readSession(runnerRoot, id);
  requireCondition(session.state.schemaVersion === 1, 'SESSION_OWNER_NOT_ATTACHED');
  requireCondition(TERMINAL_STATES.has(session.state.state), 'SESSION_ACTIVE');
  const lock = await writePrivate(session.root, 'locks/cleanup', id);
  try {
    const current = await readSession(runnerRoot, id);
    requireCondition(current.state.sequence === session.state.sequence && TERMINAL_STATES.has(current.state.state), 'CLEANUP_CONFLICT');
    // rm does not follow directory symlinks; target itself was checked by ownedPath.
    await removeTree(session.root, { force: false });
  } catch (error) { await rm(lock, { force: true }); throw error; }
  return { id, status: 'REMOVED' };
}

