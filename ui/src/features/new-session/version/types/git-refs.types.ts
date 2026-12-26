export type RefInfo = { name: string; subject: string; committedAt: string; unpushed?: boolean };
export type CommitInfo = { sha: string; subject: string; author: string; committedAt: string };
export type GitRefs = { current: (RefInfo & { dirty: boolean }) | null; changes?: number; branches: RefInfo[]; tags: RefInfo[] };
export type ResolvedCommit = { ref: string; subject: string; committedAt: string; unpushed: boolean };
