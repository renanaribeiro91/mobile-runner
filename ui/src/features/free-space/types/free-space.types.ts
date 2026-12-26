export type Entry = { bytes: number; freed: number; blocked?: string };
export type Measure = Entry | { failure: string };
export type Holder = { id: string; repositoryId?: string; uncertain: boolean };
export type Kept = { group: string; repositoryId: string; reason: 'LIVE' | 'UNSAVED' };
export type Result = { bytesFreed: number; installing?: boolean; kept?: Kept[]; groups: Record<string, Entry>; failed: { group: string; name: string; code: string }[]; blockedBy?: Holder[] };
