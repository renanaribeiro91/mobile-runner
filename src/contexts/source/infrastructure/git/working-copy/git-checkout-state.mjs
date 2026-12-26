import { requireCondition, RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { git, revision, safeRef, shaValue } from '../command/git-command.mjs';

/** Paths that differ from HEAD in the working tree (edited, added, deleted, untracked and not ignored): what is in the folder but not in the commit. */
export async function dirtyPaths(root, limit = 2000) {
  const listed = await git(root, ['ls-files', '-z', '--modified', '--deleted', '--others', '--exclude-standard'], 30000);
  return [...new Set(listed.split('\0').filter(Boolean))].slice(0, limit);
}
/** Whether a folder holds work that exists nowhere else: edits not committed, a stash, or commits (on a branch or on a detached HEAD) that no remote branch has. */
export async function hasUnsavedWork(root) {
  const [dirty, stash, unpushed, detached] = await Promise.all([dirtyPaths(root, 1), git(root, ['for-each-ref', 'refs/stash']),
    git(root, ['rev-list', '--branches', '--not', '--remotes', '-n', '1']), git(root, ['rev-list', 'HEAD', '--not', '--remotes', '-n', '1'])]);
  return dirty.length > 0 || stash !== '' || unpushed !== '' || detached !== '';
}
/** Current branch ('DETACHED' when none) and commit of a checkout: two cheap reads, no status. */
export async function readHead(root) {
  const [branch, sha] = await Promise.all([git(root, ['symbolic-ref', '--short', 'HEAD']).catch(() => 'DETACHED'), git(root, ['rev-parse', 'HEAD'])]);
  return { branch, sha };
}
/** Commit of a branch, tag or SHA as the checkout knows it now (local branch first, then origin as last fetched); never touches the network. */
export async function readRef(root, ref) {
  requireCondition(safeRef(ref), 'GIT_REF_INVALID');
  for (const name of [`refs/heads/${ref}`, `refs/remotes/origin/${ref}`, ref]) {
    const sha = await revision(root, name);
    if (shaValue(sha)) return { sha, root };
  }
  throw new RunnerError('GIT_REF_INVALID');
}
