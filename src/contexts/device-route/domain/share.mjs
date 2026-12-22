// @ts-check
import { requireCondition } from '../../../shared/domain/errors.mjs';

const shareableStates = new Set(['RUNNING', 'APP_READY']);

/** A LAN link is a temporary pass: it stops working when the time runs out or the owner revokes it. */
export const SHARE_TTL_MS = 30 * 60 * 1000;

/** Only a running web session with a loopback dev-server port can be shared on the LAN. */
export function shareTargetPort(session) {
  requireCondition(session?.platform === 'web' && shareableStates.has(session.state) &&
    Number.isInteger(session.port), 'SHARE_NOT_AVAILABLE');
  return session.port;
}

export const shareEntryPath = token => `/__share/${token}`;
export const shareUrl = (address, port, token) => `http://${address}:${port}${shareEntryPath(token)}`;
