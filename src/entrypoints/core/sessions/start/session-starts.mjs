import { randomUUID } from 'node:crypto';
import { publicSession } from '../../../../contexts/sessions/application/view/public-session.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The starts of this core: what was accepted and is not on disk yet, and the one answer to identical requests. */
export function createSessionStarts(core, { coordinator, emitSession }) {
  const starts = new Map();
  /** Starts in the background and answers at once; progress arrives as session.changed events. */
  // Accepted sessions are listed from the moment they are accepted, before their first state reaches disk.
  const starting = new Map();
  /** The intents of the sessions still being accepted, so a second start sees them before they reach the disk. */
  const startingIntents = new Map();
  /** Identical starts in the same instant share one answer: the check and the launch of a key are one step. */
  const pendingStarts = new Map();
  /** A session identical to one in progress is not started again: the one in progress is the answer, and `existing` says so. */
  async function startSession(intent, planDigest, by = 'person') {
    const { findIdenticalSession, intentKey } = await import('../../../../contexts/sessions/application/start/identical-session.mjs');
    const key = intentKey(intent);
    const pending = pendingStarts.get(key);
    if (pending) return pending.then(started => ({ ...started, existing: true }));
    const attempt = (async () => {
      const existing = await findIdenticalSession(dataDir, intent, identityContext()).catch(() => null);
      if (existing) return { ...existing, existing: true };
      const { id, ready } = launchSession(intent, planDigest);
      if (by === 'agent') void ready.then(() => core.notes.startNote(id, intent), () => {});
      return { id, state: 'STARTING' };
    })().finally(() => pendingStarts.delete(key));
    pendingStarts.set(key, attempt);
    return attempt;
  }
  /** What an identical-session check also looks at: the accepted sessions the disk does not list yet, and the state a live one holds now. */
  const identityContext = () => ({ also: [...starting.values()].flatMap(accepted => startingIntents.has(accepted.id)
    ? [{ ...accepted, intent: startingIntents.get(accepted.id) }] : []), liveState: id => coordinator.get(id)?.state });
  /** `ready` settles when the session is up (or its start failed); the window follows the same outcome through session.changed. */
  function launchSession(intent, planDigest) {
    const sessionId = randomUUID();
    const controller = new AbortController();
    starts.set(sessionId, controller);
    const accepted = { id: sessionId, state: 'STARTING', repositoryId: intent.repositoryId, stage: intent.stage, platform: intent.platform,
      variant: intent.variant ?? '', sourceMode: intent.sourceMode ?? 'local', ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}), createdAt: new Date().toISOString() };
    starting.set(sessionId, accepted);
    startingIntents.set(sessionId, intent);
    emitSession(accepted);
    const ready = new Promise(resolve => setImmediate(resolve)).then(() => coordinator.start(intent, { id: sessionId, planDigest, signal: controller.signal }));
    void ready.then(
      session => { starting.delete(sessionId); emitSession(publicSession(session)); },
      error => {
        const failed = { ...accepted, state: coordinator.get(sessionId)?.state ?? (controller.signal.aborted ? 'STOPPED' : 'FAILED'),
          reason: /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : 'SESSION_START_FAILED' };
        // A start refused before anything was saved stays listed with its reason; a saved session is listed from disk instead.
        starting.set(sessionId, failed);
        emitSession(failed);
      },
    ).finally(() => { starts.delete(sessionId); startingIntents.delete(sessionId); });
    return { id: sessionId, ready };
  }

  return { starts, starting, identityContext, startSession, launchSession };
}
