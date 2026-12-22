export const LIVE_RELOAD_CODES: Readonly<{ branch: string; noRoute: string; expired: string; noFirstScreen: string }>;
export type LiveReload = { state: 'CONFIGURED' | 'ACTIVE' | 'UNAVAILABLE' | 'FAILED'; code?: string; action?: 'restart' };
export function liveReloadOf(session: { state?: string; sourceMode?: string; live?: string; liveIssue?: string; deviceRequests?: number }): LiveReload | undefined;
