// @ts-check
/** The iPhone sends one complete picture when it connects and then only what changes: what came since is kept for whoever opens its screen later. Past this much, that one asks the iPhone to connect again. */
export const MAX_KEPT = 128 << 20;
/** Nobody looks at the phone: its connection waits this long, so coming back asks nothing of the person. */
export const LINGER_MS = 5 * 60_000;
