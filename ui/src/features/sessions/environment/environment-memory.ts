export type Changes = Record<string, { via: string | null; reason?: string; degraded?: boolean }>;
export type Platform = 'web' | 'android' | 'ios';
export type Place = { latitude: string; longitude: string };

/** What each session's device last said it accepts: coming back to the tab shows it at once and reads again behind it. */
export const lastRead = new Map<string, Changes>();
/** The place the person last applied in each session: the fields start there. */
export const lastPlace = new Map<string, Place>();
/** The option the person last applied in each row, per session: coming back to the tab shows which one is on. */
export const lastApplied = new Map<string, Record<string, string>>();
/** Forgets what was kept for a session that no longer exists. */
export function forgetEnvironment(sessionId: string) { lastRead.delete(sessionId); lastPlace.delete(sessionId); lastApplied.delete(sessionId); }
