export type Entry = { n: number; type: string; t: number; action: unknown };
export type Diff = { path: string; kind: 'added' | 'removed' | 'changed'; before?: unknown; after?: unknown };
export type Snapshot = { available: boolean; message?: string; reason?: string; actions: Entry[]; last: number; state?: unknown; diff?: Diff[] };
