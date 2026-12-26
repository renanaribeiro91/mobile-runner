// @ts-check
import path from 'node:path';
import { SESSION_ID } from '../../../src/shared/domain/sessions/identity/session-id.constants.mjs';

/** The video extension the hidden window's encoder produces. @param {string} type */
export const extensionOf = type => type.startsWith('video/mp4') ? 'mp4' : 'webm';

/** A recording file the core may ask for: inside dataDir/artifacts/<session>/videos, with a video extension. @param {string} dataDir @param {string} sessionId @param {unknown} file */
export function allowedFile(dataDir, sessionId, file) {
  if (!SESSION_ID.test(sessionId) || typeof file !== 'string' || !path.isAbsolute(file)) return false;
  const folder = path.join(dataDir, 'artifacts', sessionId, 'videos');
  const relative = path.relative(folder, path.resolve(file));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) && !relative.includes(path.sep) && /\.(mp4|webm)$/.test(relative);
}
