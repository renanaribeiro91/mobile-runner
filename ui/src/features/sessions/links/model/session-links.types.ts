import type { LinkView } from './linked-projects.types';

/** A linked project with who else still uses its session: one nobody else uses can stop along. */
export type LinkedView = LinkView & { startedHere: boolean; others: string[] };
