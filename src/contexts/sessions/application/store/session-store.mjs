// @ts-check
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath, privateDirectory, writePrivate } from '../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../shared/files/content/raw-fs.mjs';
import { OWNER } from '../start/session.constants.mjs';

// Sessions written before the app was renamed carry `<prefix>-mobile-runner`; their journal is immutable, so the owner is accepted as is.
const ownedByRunner = owner => typeof owner === 'string' && /^([a-z0-9]+-)*mobile-runner$/.test(owner);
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
export async function writeState(session, next) {
  if (next.schemaVersion === 3) await writePrivate(session.root, `receipts/state-${String(next.sequence).padStart(8, '0')}.json`, JSON.stringify(next));
  const temp = await writePrivate(session.root, `state-${randomUUID()}.tmp`, JSON.stringify(next));
  await rename(temp, await ownedPath(session.root, 'state.json', { existing: true }));
}
