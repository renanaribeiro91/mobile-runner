// @ts-check
// What both the screenshots and the recordings of a session ask before they touch anything.
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { privateDirectory } from '../../../../shared/files/paths/owned-paths.mjs';
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { isPhysicalIos } from '../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';

export const stampOf = (/** @type {Date} */ date) => date.toISOString().replace(/[:.]/g, '-');

/** @param {{ dataDir: string, live: (id: string) => any }} deps */
export function createEvidenceSession({ dataDir, live }) {
  const liveSession = (/** @type {string} */ sessionId) => {
    const session = live(sessionId);
    if (!isRunning(session)) throw new RunnerError('SESSION_NOT_LIVE');
    return session;
  };
  const nativeDevice = (/** @type {any} */ session) => {
    if (!session.device?.id || isPhysicalIos(session.device.id)) throw new RunnerError('CAPTURE_UNSUPPORTED');
    return session.device.id;
  };
  const store = async (/** @type {string} */ sessionId, /** @type {string} */ kind) => privateDirectory(dataDir, `artifacts/${sessionId}/${kind}`);

  return { liveSession, nativeDevice, store };
}
