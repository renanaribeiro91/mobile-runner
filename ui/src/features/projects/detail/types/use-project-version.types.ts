import type { RefInfo } from '../../../new-session/version/types/git-refs.types';

export type GitRefs = { current: (RefInfo & { dirty: boolean }) | null; branches: RefInfo[]; tags: RefInfo[] };
export type Selection = { sourceMode: 'local' | 'ref'; ref?: string };
