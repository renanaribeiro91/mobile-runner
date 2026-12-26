import type { Share } from '../types/share-session.types';

/** What each session shares while the link is valid: switching sessions and coming back shows it as it was. */
export const shares = new Map<string, Share>();
export const watchers = new Set<() => void>();
export const setShare = (sessionId: string, next: Share) => { shares.set(sessionId, next); for (const watcher of watchers) watcher(); };
export const forgetShare = (sessionId: string) => { shares.delete(sessionId); };
export const isSharing = (sessionId: string) => shares.get(sessionId)?.enabled === true;
