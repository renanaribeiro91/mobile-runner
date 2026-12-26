import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { findRepository } from '../../../projects/application/registration/catalog.mjs';
import { listSessions } from '../store/session-store.mjs';
import { portOwner } from '../../../../shared/process/ports/port-listeners.mjs';
import { LIVE_STATES as LIVE } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { CLOSING_MS, UNSEEN_MS, RUNNER_OWN } from './port-conflict.constants.mjs';

/** What a busy fixed port says to the person: who holds it and the action that frees it; no action when the owner is unknown. `releaseMs`: how long it is worth waiting, because our own session is closing or nobody is seen listening there any more. */
export async function fixedPortConflict(root, port, { ownerOf = portOwner, sessionsOf = listSessions } = {}) {
  const owner = await ownerOf(port);
  const session = (await sessionsOf(root)).find(candidate => LIVE.has(candidate.state) &&
    (owner ? [owner.pid, ...owner.starters].includes(candidate.processOwner?.pid) : candidate.port === port));
  if (session) {
    const project = (await findRepository(root, session.repositoryId, { optional: true }))?.manifest.displayName ?? session.repositoryId;
    return { message: `A porta ${port} está ocupada pela sessão de ${project}.`, ...(session.state === 'STOPPING' ? { releaseMs: CLOSING_MS } : { action: { kind: 'stop-session', sessionId: session.id, label: 'Parar sessão' } }) };
  }
  if (!owner) return { message: `A porta ${port} está ocupada por outro programa. Feche-o e tente de novo.`, releaseMs: UNSEEN_MS };
  return { message: `A porta ${port} está ocupada por ${owner.name}.`, action: { kind: 'stop-port-owner', port, pid: owner.pid, label: 'Encerrar processo' } };
}

/** Ends the program on a port only while it is still the one the person was shown; SIGTERM to that process, never its group. */
export async function stopPortOwner(port, pid, { ownerOf = portOwner, kill = process.kill } = {}) {
  const owner = await ownerOf(port);
  requireCondition(owner && owner.pid === pid && pid !== process.pid, 'PORT_OWNER_CHANGED');
  try { kill(pid, 'SIGTERM'); } catch { throw new RunnerError('PROCESS_STOP_FAILED'); }
  return { port, pid };
}

/** What the agent never frees by ending its owner: the Runner itself, the program that started it, and what it talks to devices through (the adb server and the emulators' ports). */
export function protectedPortOwner(port, owner, { pids = [process.pid, process.ppid] } = {}) {
  return pids.includes(owner.pid) || port === 5037 || (port >= 5554 && port <= 5585) || RUNNER_OWN.test(owner.name ?? '');
}
