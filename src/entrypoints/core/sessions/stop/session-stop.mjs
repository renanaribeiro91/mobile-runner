import { publicSession } from '../../../../contexts/sessions/application/view/public-session.mjs';
import { checkedAlsoStop } from '../../../../contexts/sessions/application/links/session-links.mjs';
import { stopSession } from '../../../../contexts/sessions/application/stop/session-stop.mjs';
import { STOPPED_BY_YOU } from '../../../../contexts/sessions/domain/end/stop-reason.constants.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The one way a session is stopped, whoever asks. */
export function createSessionStop(core, { coordinator, shares, starts, emitSession }) {
  /** Stops a session: its screen, its recording and its link go first, then the app and its server. */
  async function stopNow(sessionId, alsoStop = []) {
    // Providers stop only when asked, and only the ones this session links and nobody else still uses.
    const others = await checkedAlsoStop(dataDir, sessionId, alsoStop);
    core.screens.stopScreen(sessionId);
    await core.control.controls.drop(sessionId);
    await core.recordings.evidence.stopAll(sessionId);
    await shares.stop(sessionId);
    let result;
    const controller = starts.get(sessionId);
    if (controller) controller.abort(new DOMException(STOPPED_BY_YOU, 'AbortError'));
    if (controller) result = { id: sessionId, state: 'STOPPING' };
    else if (coordinator.get(sessionId)) {
      void coordinator.stop(sessionId, { byYou: true }).then(
        session => emitSession(publicSession(session)),
        () => emitSession({ id: sessionId, state: coordinator.get(sessionId)?.state ?? 'STOPPING', reason: 'PROCESS_STOP_FAILED' }),
      );
      result = { id: sessionId, state: 'STOPPING' };
    }
    else result = publicSession(await stopSession(dataDir, sessionId));
    emitSession(result);
    for (const id of others) await stopNow(id);
    return result;
  }

  return stopNow;
}
