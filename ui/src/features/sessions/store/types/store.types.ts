import type { TabProblem } from '../../workspace/tabs/types/tab-notice.types';


export type Entry = { n: number; type: string; t: number; action: unknown };
export type Diff = { path: string; kind: 'added' | 'removed' | 'changed'; before?: unknown; after?: unknown };
export type Snapshot = { available: boolean; message?: string; reason?: string; actions: Entry[]; last: number; state?: unknown; diff?: Diff[] };
/** The actions since the app started; `run` tells one start from the next. */
export type StoreRun = { run: number; entries: Entry[]; info: Snapshot | null };
/** What was read about the action `of`. */
export type StoreAnswer = { of: { run: number; n: number }; detail?: Snapshot; problem?: TabProblem };
