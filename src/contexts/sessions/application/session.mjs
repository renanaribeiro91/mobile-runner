// @ts-check
import { contactSession } from '../../observation/infrastructure/logs/console/control.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { ownerIdentified, probeFolder, recordedPidAlive, probeProcesses, stopProcesses } from '../infrastructure/session-processes.mjs';
import { isUncertain } from '../../../shared/domain/sessions/session-states.mjs';
import { LIVE_STATES, TERMINAL_STATES } from '../../../shared/domain/sessions/session-states.constants.mjs';
import { ownedPath, privateDirectory, writePrivate } from '../../../shared/files/owned-paths.mjs';
import { releaseLogStore, sessionLogStore } from '../../observation/infrastructure/logs/storage/shared-log-stores.mjs';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { removeTree, rename } from '../../../shared/files/raw-fs.mjs';
import { OWNER } from './session.constants.mjs';

// Sessions written before the app was renamed carry `<prefix>-mobile-runner`; their journal is immutable, so the owner is accepted as is.
const ownedByRunner = owner => typeof owner === 'string' && /^([a-z0-9]+-)*mobile-runner$/.test(owner);
const terminal = TERMINAL_STATES;
const transitions = { CREATED: ['STAGING', 'NOT_RUN', 'FAILED', 'STOPPED'], STAGING: ['STARTING', 'FAILED', 'STOPPED'], STARTING: ['RUNNING', 'FAILED', 'STOPPED'], RUNNING: ['FAILED', 'STOPPED'] };
export async function createSession(runnerRoot) {
  const id = randomUUID();
  await mkdir(runnerRoot, { recursive: true, mode: 0o700 });
  await privateDirectory(runnerRoot, 'sessions');
  const root = await ownedPath(runnerRoot, `sessions/${id}`);
  await mkdir(root, { mode: 0o700 });
  for (const dir of ['workspaces', 'artifacts', 'logs', 'receipts', 'locks', 'reports']) await mkdir(path.join(root, dir), { mode: 0o700 });
  const state = { schemaVersion: 1, id, owner: OWNER, state: 'CREATED', sequence: 0, createdAt: new Date().toISOString() };
  await writePrivate(root, 'session.json', JSON.stringify(state));
  return { root, state };
}
export async function readSession(runnerRoot, id) {
  requireCondition(typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id), 'SESSION_ID_INVALID');
  const root = await ownedPath(runnerRoot, `sessions/${id}`, { existing: true }).catch(error => {
    requireCondition(error.code !== 'ENOENT', 'SESSION_NOT_FOUND');
    throw error;
  });
  let file;
  let version = 1;
  try { file = await ownedPath(root, 'session.json', { existing: true }); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    version = 2;
    file = await ownedPath(root, 'state.json', { existing: true });
  }
  const state = JSON.parse(await readFile(file, 'utf8'));
  requireCondition(state.id === id && ownedByRunner(state.owner) &&
    (version === 1 ? state.schemaVersion === 1 : [2,3].includes(state.schemaVersion)), 'SESSION_OWNERSHIP_INVALID');
  if (state.schemaVersion === 3) {
    requireCondition(Number.isSafeInteger(state.sequence) && state.sequence > 0, 'SESSION_JOURNAL_INVALID');
    const receipt = async sequence => {
      try {
        const file = await ownedPath(root, `receipts/state-${String(sequence).padStart(8, '0')}.json`, { existing: true });
        return JSON.parse(await readFile(file, 'utf8'));
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    };
    const current = await receipt(state.sequence);
    requireCondition(current && JSON.stringify(current) === JSON.stringify(state), 'SESSION_JOURNAL_INVALID');
    const next = await receipt(state.sequence + 1);
    if (next) {
      requireCondition(next.schemaVersion === state.schemaVersion && next.id === id && next.owner === state.owner &&
        next.sequence === state.sequence + 1, 'SESSION_JOURNAL_INVALID');
      return { root, state: next, diskSequence: state.sequence };
    }
  }
  return { root, state };
}
export async function transition(session, next) {
  requireCondition(session.state.schemaVersion === 1, 'SESSION_OWNER_NOT_ATTACHED');
  requireCondition(transitions[session.state.state]?.includes(next), 'SESSION_TRANSITION_INVALID');
  const lock = await writePrivate(session.root, 'locks/transition', String(session.state.sequence));
  try {
    const current = JSON.parse(await readFile(await ownedPath(session.root, 'session.json', { existing: true }), 'utf8'));
    requireCondition(current.sequence === session.state.sequence && current.state === session.state.state, 'SESSION_CONFLICT');
    const state = { ...current, state: next, sequence: current.sequence + 1 };
    const temp = await writePrivate(session.root, `state-${randomUUID()}.json`, JSON.stringify(state));
    await rename(temp, await ownedPath(session.root, 'session.json', { existing: true }));
    session.state = state;
    return state;
  } finally { await rm(lock); }
}
const listed = new Map();
/** Stat of what readSession reads without re-validating: the state file and the receipts folder, so a changed session is never served from the cache. */
async function sessionStamp(directory, id) {
  const stamp = async name => stat(path.join(directory, id, name)).then(item => `${item.ino}:${item.size}:${item.mtimeMs}`, () => '-');
  return (await Promise.all(['session.json', 'state.json', 'receipts'].map(stamp))).join('|');
}
export async function listSessions(runnerRoot) {
  let directory;
  try { directory = await ownedPath(runnerRoot, 'sessions', { existing: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const ids = (await readdir(directory)).filter(id => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id));
  const sessions = [];
  const previous = listed.get(directory) ?? new Map();
  const current = new Map();
  listed.set(directory, current);
  // Sessions are independent files: read them in groups instead of one by one (hundreds accumulate).
  for (let start = 0; start < ids.length; start += 24) {
    const group = await Promise.all(ids.slice(start, start + 24).map(async id => {
      try {
        const stamp = await sessionStamp(directory, id);
        const hit = previous.get(id);
        if (hit?.stamp === stamp) { current.set(id, hit); return structuredClone(hit.state); }
        const { state } = await readSession(runnerRoot, id);
        current.set(id, { stamp, state: structuredClone(state) });
        return state;
      }
      catch (error) {
        // A crash before the first state write leaves a directory to preserve, not a session to recover;
        // a session removed between readdir and this read is simply gone, never a failure of the whole list.
        if (error.code !== 'ENOENT' && error.code !== 'SESSION_NOT_FOUND') throw error;
        return null;
      }
    }));
    sessions.push(...group.filter(Boolean));
  }
  // Newest first: readdir order is by UUID, which says nothing about time.
  return sessions.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}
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
    if (terminal.has(session.state.state)) return session.state;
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
    if (terminal.has(current.state.state)) return current.state;
    await delay(100);
  }
  requireCondition(false, 'SESSION_STOP_PENDING');
}
export async function cleanupSession(runnerRoot, id) {
  const session = await readSession(runnerRoot, id);
  requireCondition(session.state.schemaVersion === 1, 'SESSION_OWNER_NOT_ATTACHED');
  requireCondition(terminal.has(session.state.state), 'SESSION_ACTIVE');
  const lock = await writePrivate(session.root, 'locks/cleanup', id);
  try {
    const current = await readSession(runnerRoot, id);
    requireCondition(current.state.sequence === session.state.sequence && terminal.has(current.state.state), 'CLEANUP_CONFLICT');
    // rm does not follow directory symlinks; target itself was checked by ownedPath.
    await removeTree(session.root, { force: false });
  } catch (error) { await rm(lock, { force: true }); throw error; }
  return { id, status: 'REMOVED' };
}

const liveV2 = LIVE_STATES;
/** The reason a session left behind says about its processes, read from the real ones. */
async function orphanReason(state, sessionRoot, { probe = probeFolder } = {}) {
  if (state.ownsProcesses === false) return 'PROCESS_EXITED';
  const owner = state.processOwner;
  // No identity recorded: nothing running in the session's folder is the only proof that nothing of it runs.
  if (state.schemaVersion !== 3 || !ownerIdentified(owner)) return !(await recordedPidAlive(owner)) && await probe(sessionRoot) === 'GONE' ? 'PROCESS_EXITED' : 'PROCESS_OWNERSHIP_UNVERIFIED';
  return await probeProcesses(owner) === 'GONE' ? 'PROCESS_EXITED' : 'CLEANUP_UNVERIFIED';
}
async function writeState(session, next) {
  if (next.schemaVersion === 3) await writePrivate(session.root, `receipts/state-${String(next.sequence).padStart(8, '0')}.json`, JSON.stringify(next));
  const temp = await writePrivate(session.root, `state-${randomUUID()}.tmp`, JSON.stringify(next));
  await rename(temp, await ownedPath(session.root, 'state.json', { existing: true }));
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
/** Called by the lock holder at startup, preserving uncertain process ownership. */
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
    if (!liveV2.has(state.state)) continue;
    // shortcut: recovery never signals a PGID without a live, attested supervisor.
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

// A link switched to the published address no longer uses the provider's session.
const uses = (consumer, providerId) => consumer.links?.some(link => link.sessionId === providerId && link.source !== 'published');

/**
 * Who uses whom, derived from the live consumers (the only ones that record links): a provider gets `usedBy`,
 * and each link of a consumer carries the state of the session serving it.
 */
export function withLinkUsers(sessions) {
  const byId = new Map(sessions.map(session => [session.id, session]));
  const live = session => liveV2.has(session.state);
  return sessions.map(session => {
    const usedBy = sessions.filter(other => live(other) && uses(other, session.id)).map(other => ({ id: other.id, repositoryId: other.repositoryId }));
    const orphan = !usedBy.length && live(session) && sessions.some(other => other.links?.some(link => link.sessionId === session.id));
    return { ...session, ...(session.links?.length ? { links: session.links.map(link => ({ ...link, state: byId.get(link.sessionId)?.state ?? 'STOPPED' })) } : {}), ...(usedBy.length ? { usedBy } : {}), ...(orphan ? { unused: true } : {}) };
  });
}
/** The provider sessions a stop may take along: linked by this session and used by no other live one. */
export async function checkedAlsoStop(runnerRoot, consumerId, ids) {
  if (!ids.length) return [];
  const sessions = await listSessions(runnerRoot);
  const consumer = sessions.find(session => session.id === consumerId);
  for (const id of ids) {
    requireCondition(consumer?.links?.some(link => link.sessionId === id), 'ARGUMENT_INVALID');
    requireCondition(!sessions.some(other => other.id !== consumerId && liveV2.has(other.state) && uses(other, id)), 'LINKED_PROVIDER_IN_USE');
  }
  return ids;
}

/** Whether nothing of an uncertain session runs, read now; nothing is written. */
export async function sessionIsGone(runnerRoot, state, probes) {
  return await orphanReason(state, await ownedPath(runnerRoot, `sessions/${state.id}`, { existing: true }), probes) === 'PROCESS_EXITED';
}
