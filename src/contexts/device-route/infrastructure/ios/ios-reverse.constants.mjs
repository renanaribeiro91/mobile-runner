// @ts-check
/** Pool connections kept waiting per port: a page opens about six at once, and each one used is replaced at once. */
export const IDLE = 4;
export const RETRY_MS = 250;
export const MAX_RETRY_MS = 5000;
/** A port that does not open at once (the phone still closing an earlier session's, a connection that fell) is tried for this long before it counts as failed. */
export const OPEN_MS = 20000;
