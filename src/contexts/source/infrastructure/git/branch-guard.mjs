import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { readHead } from './git-sources.mjs';
import { gitFolders } from './project-watch.mjs';
import { GIT_LOCK_STALE_MS, GIT_POLL_MS, GIT_SETTLE_MS } from './branch-guard.constants.mjs';

const touchedAt = file => stat(file).then(info => info.mtimeMs, () => 0);
/** With the reftable format the HEAD file never changes, so only Git itself can tell the branch. */
const HEAD_ELSEWHERE = /refs\/heads\/\.invalid/;

/**
 * Whether the folder is still on the branch the session began with, cheap enough to ask at every file. A commit on the same branch is the same
 * session; another branch, or another commit on a detached HEAD, is not.
 */
export async function createBranchGuard({ root, expected }) {
  const { gitDir } = await gitFolders(root);
  const file = name => path.join(gitDir, name);
  let confirmed = null;
  async function look() {
    const [head, index, lock] = await Promise.all([readFile(file('HEAD'), 'utf8'), touchedAt(file('index')), touchedAt(file('index.lock'))]);
    return { head, index, locked: lock > 0 && Date.now() - lock < GIT_LOCK_STALE_MS };
  }
  const settled = seen => !seen.locked && Math.abs(Date.now() - seen.index) >= GIT_SETTLE_MS;
  return {
    /** Waits for a running Git command to end and answers `same`, `changed` or, when `cancelled` says so first, `cancelled`. */
    async confirm(cancelled = () => false) {
      let seen = await look();
      while (!settled(seen)) {
        if (cancelled()) return 'cancelled';
        await new Promise(resolve => setTimeout(resolve, GIT_POLL_MS));
        seen = await look();
      }
      if (seen.head !== confirmed?.head || HEAD_ELSEWHERE.test(seen.head)) {
        const { branch, sha } = await readHead(root);
        if (branch !== expected.branch || (branch === 'DETACHED' && sha !== expected.sha)) return 'changed';
      }
      confirmed = seen;
      return 'same';
    },
    /** Whether Git did anything in the folder since the last `confirm`: what was read meanwhile may belong to another branch. */
    async untouched() {
      const seen = await look();
      return !seen.locked && seen.head === confirmed?.head && seen.index === confirmed.index;
    },
  };
}
