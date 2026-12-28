// @ts-check
export const CALL_TIMEOUT_MS = 5 * 60 * 1000;
/** What the connection tells on its own: never counted as the agent working. */
export const QUIET = new Set(['agents.profile', 'agents.call']);
