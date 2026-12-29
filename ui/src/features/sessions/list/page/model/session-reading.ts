import { mainStatus } from '../../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import type { Session } from '../../../shared/state/types/session.types';
import { SESSION_ID } from '../../../../../../../src/shared/domain/sessions/identity/session-id.constants.mjs';

function validArtifact(artifact: Session['artifact']) {
  return artifact === undefined || (typeof artifact === 'object' && /^[^/\\\0]{1,200}$/.test(artifact.name) &&
    ['apk', 'aab', 'app', 'ipa'].includes(artifact.kind) && /^[a-f0-9]{64}$/.test(artifact.sha256) && Number.isSafeInteger(artifact.bytes));
}

/** What the core sent is a session this screen can show; anything else is left out. */
function isSession(value: unknown): value is Session {
  if (!value || typeof value !== 'object') return false;
  const item = value as Session;
  return SESSION_ID.test(item.id) && typeof item.state === 'string' &&
    Object.hasOwn(mainStatus, item.state) &&
    ['repositoryId', 'stage', 'stageName', 'platform', 'variant', 'createdAt', 'reason', 'commitSha', 'sourceMode', 'ref', 'readiness', 'appReady', 'appStatus', 'serverUrl', 'remoteUrl', 'device'].every(key => {
      const field = item[key as keyof Session];
      return field === undefined || typeof field === 'string';
    }) && (item.port === undefined || Number.isInteger(item.port)) &&
    (item.appWarnings === undefined || Number.isInteger(item.appWarnings)) &&
    [item.serverUrl, item.remoteUrl].every(url => url === undefined || /^http:\/\/(127\.0\.0\.1|localhost):\d+(\/|$)/.test(url)) &&
    (item.commit === undefined || (typeof item.commit === 'object' && item.commit !== null && Object.values(item.commit).every(value => typeof value === 'string'))) &&
    validArtifact(item.artifact) && (item.screen === undefined || ['interactive', 'preview'].includes(item.screen)) &&
    (item.emulator === undefined || typeof item.emulator === 'boolean');
}

/** The list read again is the same list: what a row shows changes only with these fields. */
const versionOf = (session: Session) => [session.id, session.state, session.updatedAt, session.appStatus, session.readiness, session.links?.map(link => `${link.state}${link.source ?? ''}${link.fallbackReason ?? ''}`).join(), session.usedBy?.length, session.unused].join('|');
export const unchanged = (before: Session[], after: Session[]) => before.length === after.length && before.every((session, at) => versionOf(session) === versionOf(after[at]));
/** The sessions of an answer, newest first. */
export function readSessions(answer: unknown): Session[] {
  if (!Array.isArray(answer)) throw new Error('Invalid session list');
  return answer.filter(isSession).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}
