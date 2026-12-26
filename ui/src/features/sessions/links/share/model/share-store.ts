import type { Share } from '../types/share-session.types';
import { createListeners } from '../../../../../../../src/shared/domain/events/listeners.mjs';

/** What each session shares while the link is valid: switching sessions and coming back shows it as it was. */
export const shares = new Map<string, Share>();
const changed = createListeners();
export const watchShares = changed.add;
export const setShare = (sessionId: string, next: Share) => { shares.set(sessionId, next); changed.tell(); };
export const forgetShare = (sessionId: string) => { shares.delete(sessionId); };
export const isSharing = (sessionId: string) => shares.get(sessionId)?.enabled === true;
