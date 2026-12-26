import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { isStageName } from '../../../../../../shared/domain/sessions/pipeline/stage.mjs';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { STOPPED_BY_YOU } from '../../../../domain/end/stop-reason.constants.mjs';
import { OWNER } from '../../../start/session.constants.mjs';
import { SESSION_NAME, INTENT_FIELDS, MAX_LINKS } from './session-entry.constants.mjs';
import { DIGEST } from '../../../../../../shared/domain/values/state/digests.constants.mjs';
import { PLATFORMS } from '../../../../../../shared/domain/devices/platforms.constants.mjs';

const validLink = link => typeof link?.repositoryId === 'string' && (link.sourceMode === 'local' ? link.ref === undefined
  : link.sourceMode === 'ref' && typeof link.ref === 'string' && link.ref !== '');

/** The request as Start accepts it, in a copy of its own: a caller changing its object meanwhile changes nothing here. */
export function acceptedIntent(input, { id, planDigest }) {
  requireCondition(input && typeof input === 'object' && !Array.isArray(input) && typeof input.repositoryId === 'string' && isStageName(input.stage) &&
    PLATFORMS.includes(input.platform) && SESSION_NAME.test(id) && DIGEST.test(planDigest) && Object.keys(input).every(key => INTENT_FIELDS.includes(key)), 'COMMAND_INVALID');
  requireCondition(input.links === undefined || (Array.isArray(input.links) && input.links.length <= MAX_LINKS && input.links.every(validLink)), 'COMMAND_INVALID');
  return JSON.parse(JSON.stringify(input));
}

/** The session's own folder; an id already in use never shares one. */
export async function createSessionFolder(root, id) {
  await mkdir(await ownedPath(root, 'sessions'), { recursive: true, mode: 0o700 });
  const folder = await ownedPath(root, `sessions/${id}`);
  try { await mkdir(folder, { mode: 0o700 }); }
  catch (error) { throw error.code === 'EEXIST' ? new RunnerError('RUNNER_BUSY') : error; }
  await mkdir(path.join(folder, 'receipts'), { mode: 0o700 });
  return folder;
}

function firstState({ id, intent, install, planDigest, commitSha }) {
  const now = new Date().toISOString(), { repositoryId, stage, platform, variant, sourceMode = 'local', ref } = intent;
  return { schemaVersion: 3, owner: OWNER, id, repositoryId, ...(install ? { install: true } : {}), ownsProcesses: false, stage, platform, variant,
    // Known from the first state, so a start that fails early still says which way it was started.
    sourceMode, ...(sourceMode === 'ref' ? { ref } : {}),
    // What "Rodar de novo" repeats; the intent holds choices only, never config values.
    intent: Object.fromEntries(INTENT_FIELDS.filter(key => intent[key] !== undefined).map(key => [key, intent[key]])),
    createdAt: now, commitSha, planDigest, state: 'READY', readiness: 'UNVERIFIED', appReady: 'UNVERIFIED', updatedAt: now };
}

/** A session in this process: its state, what it opened and how to interrupt it. */
export function createEntry({ id, folder, intent, install, planDigest, commitSha, onPhase }) {
  return { id, root: folder, controller: new AbortController(), writes: Promise.resolve(), reservation: null, process: null, stopRequested: false, closing: null,
    install, onPhase, state: firstState({ id, intent, install, planDigest, commitSha }) };
}

/** Cancelling the start interrupts the session; `entry.detach` ends that link. */
export function followCancel(entry, signal) {
  const abort = () => { entry.stopRequested = true; entry.stoppedByYou ||= signal?.reason?.message === STOPPED_BY_YOU; entry.controller.abort(); };
  signal?.addEventListener('abort', abort, { once: true });
  entry.detach = () => signal?.removeEventListener('abort', abort);
  return { check: () => { if (signal?.aborted) abort(); } };
}
