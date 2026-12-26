export type Entry = { bytes: number; freed: number; blocked?: string };
export type Measure = Entry | { failure: string };
export type Holder = { id: string; repositoryId?: string; uncertain: boolean };
export type Kept = { group: string; repositoryId: string; reason: 'LIVE' | 'UNSAVED' };
export type Result = { bytesFreed: number; installing?: boolean; kept?: Kept[]; groups: Record<string, Entry>; failed: { group: string; name: string; code: string }[]; blockedBy?: Holder[] };
/** What was measured so far: a group not measured yet is absent. `holders` are the sessions in the way and `kept` the working copies that stay. */
export type Usage = { groups: Record<string, Measure>; holders: Holder[]; kept: Kept[]; installing: boolean };
export type Cleaning = { busy: boolean; message: string; failures: string[] };
export type RegisteredProject = { id?: string; manifest?: { displayName?: string } };
