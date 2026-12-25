import { invoke } from '../../../shared/runner/runner';
import { since } from './commit-age';
import type { CommitInfo, RefInfo } from './git-refs.types';

export type GitRefs = { current: (RefInfo & { dirty: boolean }) | null; changes?: number; branches: RefInfo[]; tags: RefInfo[] };

/** The branches and tags of a project; null when they could not be read. */
export const readRefs = (repositoryId: string): Promise<GitRefs | null> => invoke('git.branches', { repositoryId }).then(result => {
  const found = result as Partial<GitRefs> | null;
  return Array.isArray(found?.branches) && Array.isArray(found?.tags) ? found as GitRefs : null;
}, () => null);

export const findCommit = async (repositoryId: string, sha: string) => (await invoke('git.branches', { repositoryId, find: sha }) as { commit: CommitInfo | null }).commit;

export type ResolvedCommit = { ref: string; subject: string; committedAt: string; unpushed: boolean };
/** The commit a Branch session would run, resolved as the plan does: local references may predate the remote. */
export const resolveCommit = (repositoryId: string, ref: string): Promise<ResolvedCommit | null> => invoke('git.branches', { repositoryId, resolve: ref }).then(result => {
  const found = (result as { resolved?: { subject?: unknown; committedAt?: unknown; unpushed?: unknown } } | null)?.resolved;
  return typeof found?.subject === 'string' && typeof found.committedAt === 'string' ? { ref, subject: found.subject, committedAt: found.committedAt, unpushed: found.unpushed === true } : null;
}, () => null);

const lastChange = (info: { subject: string; committedAt: string }, unpushed: boolean, branch?: string) =>
  `${branch ? `${branch} · última alteração` : 'Última alteração:'} “${info.subject}” · ${since(info.committedAt)}${unpushed ? ' · ainda não enviada' : ''}`;
export const folderChange = (refs: GitRefs | null) => refs?.current
  ? `${lastChange(refs.current, refs.current.unpushed === true, refs.current.name)}${refs.changes ? ` · ${refs.changes} ${refs.changes === 1 ? 'alteração sem commit' : 'alterações sem commit'}` : ''}` : '';
export const commitChange = (commit: ResolvedCommit) => lastChange(commit, commit.unpushed);
