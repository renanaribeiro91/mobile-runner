import { git, revision, safeRef, shaValue } from '../command/git-command.mjs';
import { cacheFor, refreshCache, slot } from './git-remote-cache.mjs';
import { readHead } from '../working-copy/git-checkout-state.mjs';
import { requireCondition, RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { DIVIDER, REMOTE_PROBLEMS } from './git-sources.constants.mjs';

/** Local files that are not in the version and never go into a session workspace: credentials and keys seeded from the folder or live-synced. */
export const isSecretPath = relative => /(^|\/)(\.env(\..*)?|secrets\..*|\.npmrc|[^/]*\.(pem|p12|keystore|jks))$/.test(relative);

const modeFor = (options, id) => options[id + '-source-mode'] ?? options['source-mode'] ?? 'local';
const refFor = (options, id) => options[id + '-ref'] ?? null;
async function lastCommit(root, sha) {
  const [committedAt, subject] = (await git(root, ['log', '-1', `--format=%cI${DIVIDER}%s`, sha])).split(DIVIDER);
  return { committedAt, subject };
}
async function isAncestor(root, ancestor, descendant) {
  try { await git(root, ['merge-base', '--is-ancestor', ancestor, descendant]); return true; } catch { return false; }
}
/**
 * The commit a branch means: the local one when it contains the remote, the remote when it is ahead, and both
 * (`diverged`) when they split, unless `prefer` picks one. A tag or a SHA resolves as is.
 */
export async function resolveBranchSource(id, root, ref, { fetch = false, prefer } = {}) {
  requireCondition(safeRef(ref), 'GIT_REF_INVALID');
  const reachable = fetch ? await refreshCache(id, root, ref) : true;
  const local = await revision(root, 'refs/heads/' + ref);
  const cache = await cacheFor(id);
  const cached = await revision(cache, slot(ref, 'remote')).catch(() => null);
  const remote = cached ?? await revision(root, 'refs/remotes/origin/' + ref);
  const remoteRoot = cached ? cache : root;
  const base = { offline: reachable !== true, ...(reachable === true ? {} : { remoteProblem: reachable }), unpushed: false };
  if (!local && !remote) {
    // A version nowhere on this machine and no way to fetch it: say why the server could not be reached instead of a generic Git failure.
    const exact = await git(root, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).catch(error => {
      throw reachable === true ? error : new RunnerError(REMOTE_PROBLEMS[reachable]);
    });
    requireCondition(shaValue(exact), 'GIT_REF_INVALID');
    return { ...base, sha: exact, root, resolution: 'exact', lastCommit: await lastCommit(root, exact) };
  }
  const pick = (sha, from, resolution) => ({ ...base, sha, root: from, resolution, unpushed: local === sha && sha !== remote });
  let chosen;
  if (!remote) chosen = pick(local, root, 'local');
  else if (!local) chosen = pick(remote, remoteRoot, 'remote');
  else if (local === remote) chosen = pick(local, root, 'local');
  else {
    if (remoteRoot === cache) await git(cache, ['fetch', '--no-tags', '--', root, `+refs/heads/${ref}:${slot(ref, 'local')}`]);
    const ahead = await isAncestor(remoteRoot, remote, local);
    const behind = !ahead && await isAncestor(remoteRoot, local, remote);
    if (ahead) chosen = pick(local, root, 'local');
    else if (behind) chosen = pick(remote, remoteRoot, 'remote');
    else if (prefer === 'remote') chosen = pick(remote, remoteRoot, 'remote');
    else {
      const [ahead, behind] = (await git(remoteRoot, ['rev-list', '--left-right', '--count', `${local}...${remote}`]).catch(() => '')).split(/\s+/).map(Number);
      chosen = { ...pick(local, root, prefer === 'local' ? 'local' : 'diverged'), remoteSha: remote, ...(Number.isInteger(ahead) && Number.isInteger(behind) ? { split: { ahead, behind } } : {}) };
    }
  }
  return { ...chosen, lastCommit: await lastCommit(chosen.root, chosen.sha) };
}
export async function inspectGitSource(id, root, options = {}) {
  const mode = modeFor(options, id);
  requireCondition(['local', 'ref'].includes(mode), 'SOURCE_MODE_INVALID');
  const [{ branch: currentBranch, sha: currentSha }, status] = await Promise.all([
    readHead(root),
    git(root, ['status', '--porcelain', '--untracked-files=normal']),
  ]);
  const dirty = status.length > 0;
  const requested = refFor(options, id);
  if (mode === 'local') {
    requireCondition(!requested, 'SOURCE_REF_REQUIRES_REF_MODE');
    return { id, mode, branch: currentBranch, sha: currentSha, dirty, source: 'working-tree' };
  }
  requireCondition(safeRef(requested), 'GIT_REF_INVALID');
  const resolved = await resolveBranchSource(id, root, requested, { fetch: options.fetch === true, prefer: options.prefer });
  return { id, mode, branch: requested, dirty: false, source: resolved.root === root ? 'read-only-local-git' : 'runner-git-cache', ...resolved };
}
export { modeFor };
