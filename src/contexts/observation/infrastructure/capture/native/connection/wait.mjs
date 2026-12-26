import { setTimeout as delay } from 'node:timers/promises';

/** Waits `ms`, or less when `signal` stops it; the signal keeps nothing of a wait that ended. */
export const wait = (ms, signal) => delay(ms, undefined, { signal }).catch(() => {});
