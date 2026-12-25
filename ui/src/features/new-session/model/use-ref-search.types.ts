import type { RefInfo, CommitInfo } from './git-refs.types';

export type RefOption = { value: string; label: string; detail?: string };
export type Search = { query: string; branches: RefInfo[]; tags: RefInfo[]; findCommit(sha: string): Promise<CommitInfo | null>; local?: { label: string } };
