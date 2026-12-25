// @ts-check
// Rebuildable per-session outputs; state, receipts, events, artifacts and reports are evidence and stay.
export const SESSION_OUTPUTS = ['workspace', 'workspaces', 'tool-home', 'tmp'];
export const DAY_MS = 24 * 60 * 60 * 1000;
/** A previous version of the Runner just left may still be closing. */
export const JUST_LEFT_MS = 60000;
