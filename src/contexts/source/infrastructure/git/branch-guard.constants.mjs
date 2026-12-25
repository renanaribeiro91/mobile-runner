/** Git writes the files, then the index, then the branch name: only after this long without touching the index is the branch it shows the final one. */
export const GIT_SETTLE_MS = 250;
/** A lock older than this was left behind by a Git that died: it no longer means a command is running. */
export const GIT_LOCK_STALE_MS = 60000;
export const GIT_POLL_MS = 50;
/** With the reftable format the HEAD file never changes, so only Git itself can tell the branch. */
export const HEAD_ELSEWHERE = /refs\/heads\/\.invalid/;
