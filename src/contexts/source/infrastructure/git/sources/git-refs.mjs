import { git } from '../command/git-command.mjs';
import { inspectGitSource } from './git-sources.mjs';
import { DIVIDER } from './git-sources.constants.mjs';

export async function listGitBranches(id, root) {
  const current = await inspectGitSource(id, root);
  const local = (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']))
    .split('\n').filter(Boolean);
  const cachedOrigin = (await git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin']))
    .split('\n').filter(x => x && x !== 'origin/HEAD');
  return { id, current, local, cachedOrigin, fetchedNow: false };
}
const refFormat = ['%(refname)', '%(committerdate:iso-strict)', '%(upstream)', '%(upstream:track)', '%(subject)'].join(DIVIDER);
async function readRefs(root, ...patterns) {
  const lines = await git(root, ['for-each-ref', '--sort=-committerdate', `--format=${refFormat}`, ...patterns]);
  return lines.split('\n').filter(Boolean).map(line => {
    const [ref, committedAt, upstream, track, subject] = line.split(DIVIDER);
    return { ref, committedAt, upstream, track, subject };
  });
}
/** Branches (local plus the remote ones already known), tags and the current branch, newest first; never touches the network. */
export async function listGitRefs(root) {
  const [heads, remotes, tags, current, status] = await Promise.all([
    readRefs(root, 'refs/heads'), readRefs(root, 'refs/remotes/origin'), readRefs(root, 'refs/tags'),
    git(root, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
    git(root, ['status', '--porcelain', '--untracked-files=normal']),
  ]);
  const byName = new Map();
  for (const head of heads) byName.set(head.ref.slice('refs/heads/'.length), { subject: head.subject, committedAt: head.committedAt, unpushed: !head.upstream || /ahead/.test(head.track) });
  for (const remote of remotes) {
    const name = remote.ref.slice('refs/remotes/origin/'.length);
    const known = byName.get(name);
    if (name === 'HEAD') continue;
    if (!known) byName.set(name, { subject: remote.subject, committedAt: remote.committedAt, unpushed: false });
    else if (Date.parse(remote.committedAt) > Date.parse(known.committedAt)) Object.assign(known, { subject: remote.subject, committedAt: remote.committedAt });
  }
  const branches = [...byName].map(([name, info]) => ({ name, ...info })).sort((a, b) => Date.parse(b.committedAt) - Date.parse(a.committedAt));
  const here = branches.find(branch => branch.name === current);
  return { current: here ? { ...here, dirty: status.length > 0 } : null, changes: status ? status.split('\n').length : 0, branches,
    tags: tags.map(tag => ({ name: tag.ref.slice('refs/tags/'.length), subject: tag.subject, committedAt: tag.committedAt })) };
}
/** One commit by (a prefix of) its SHA, for a pasted code; null when no commit has it. */
export async function findCommit(root, text) {
  if (!/^[a-f0-9]{7,64}$/i.test(text)) return null;
  try {
    const [sha, author, committedAt, subject] = (await git(root, ['log', '-1', `--format=%H${DIVIDER}%an${DIVIDER}%cI${DIVIDER}%s`, '--end-of-options', `${text}^{commit}`])).split(DIVIDER);
    return { sha, author, committedAt, subject };
  } catch { return null; }
}
