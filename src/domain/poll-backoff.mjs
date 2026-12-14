// @ts-check

export const POLL_BASE_MS = 2000;
export const POLL_MAX_MS = 30000;

/** The wait before the next read of a poll: it doubles while the reads fail (up to 30 s) and is 2 s again as soon as one answers. @param {number} current @param {boolean} answered */
export const nextPollDelay = (current, answered) => answered ? POLL_BASE_MS : Math.min(POLL_MAX_MS, current * 2);
