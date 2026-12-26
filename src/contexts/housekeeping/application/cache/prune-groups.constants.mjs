// @ts-check
// Rebuildable per-session outputs; state, receipts, events, artifacts and reports are evidence and stay.
export const SESSION_OUTPUTS = ['workspace', 'workspaces', 'tool-home', 'tmp'];
/** A previous version of the Runner just left may still be closing. */
export const JUST_LEFT_MS = 60000;
