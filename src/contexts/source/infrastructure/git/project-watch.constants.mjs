// @ts-check
// What git rewrites in its folder when the checkout's commit or branch changes: checkout, commit, pull, merge, reset. The index and lock files are left out.
export const GIT_SIGNALS = new Set(['HEAD', 'ORIG_HEAD', 'FETCH_HEAD', 'MERGE_HEAD', 'COMMIT_EDITMSG', 'packed-refs']);
