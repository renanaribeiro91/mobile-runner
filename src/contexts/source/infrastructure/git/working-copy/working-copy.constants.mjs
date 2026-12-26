// @ts-check
/** The working copy is stuck after this long without git writing progress (never less than the old 5-minute limit). */
export const COPY_IDLE_MS = 5 * 60 * 1000;
export const branchName = /^[A-Za-z0-9][\w./-]{0,120}$/;
