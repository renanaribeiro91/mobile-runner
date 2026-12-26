/** How many of the newest lines the first read asks for: what fits on screen, so the list appears before the whole window is read. */
export const QUICK_READ = 100;
// While the person reads above the newest line nothing leaves the top under their eyes: the list keeps growing up to this, then trims when they follow again.
export const READING_LIMIT = 10000;
// Following the newest line, the oldest leave in blocks, not one by one: the list changes shape rarely, out of sight at the top.
export const FOLLOW_LIMIT = 5000;
export const TRIM_BLOCK = 500;
/** The most one read brings; the list draws only what is in sight, so its cost does not grow with it. */
export const READ_LIMIT = 1000;
