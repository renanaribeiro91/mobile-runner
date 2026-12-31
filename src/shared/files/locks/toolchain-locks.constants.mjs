// @ts-check
/** A lock is always written whole; one that cannot be read is left by an older version closed halfway. */
export const UNREADABLE_LOCK_MS = 60 * 1000;
/** The longest an install can take (the overall limit of the Runner's install steps): a lock older than this with no recorded start time is abandoned. */
export const LOCK_CEILING_MS = 2 * 60 * 60 * 1000;
export const LEFTOVER_MS = 60 * 60 * 1000;
