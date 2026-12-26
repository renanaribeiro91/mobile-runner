import type { TabProblem } from '../../../workspace/tabs/types/tab-notice.types';


export type Kind = 'local' | 'session' | 'cookies' | 'indexeddb' | 'sqlite';
export type Selection = { kind: Kind; database?: string; table?: string; sql?: string };
export type Table = { name: string; rows?: number };
export type Page = { columns: string[]; rows: Record<string, unknown>[]; offset: number; more: boolean };
export type Databases = { names: string[]; problem?: string };
/** The key-value pair being written: a new one (no `original`) or an existing key, with its whole value read again (the table shows it cut). */
export type Editing = { key: string; value: string; original?: string };
export type StorageCall = (payload: Record<string, unknown>) => Promise<any>;
/** What is selected in the tree and from which row on. */
export type StoragePlace = { selection: Selection; offset: number };
export type StorageReading = { page: Page | null; cookieNote?: string; loading: boolean; problem: TabProblem | null };
