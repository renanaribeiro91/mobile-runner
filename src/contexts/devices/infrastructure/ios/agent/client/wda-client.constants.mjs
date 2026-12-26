// @ts-check
/** A readiness poll is one cheap request: one that has not answered by now is abandoned, so a hung forward never piles up open connections. */
export const STATUS_TIMEOUT_MS = 2000;
