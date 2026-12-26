import type { LogDetail } from '../../values/tree/types/value-tree.types';

export type LogEvent = { id?: string; sessionId: string; ts: string; channel: string; severity: string; message: string; code?: string; detail?: LogDetail; lines?: string[]; count?: number; source?: string };
export type Level = 'error' | 'warn' | 'info' | 'debug';
export type StepState = 'running' | 'done' | 'failed';
export type Step = { key: string; name: string; state: StepState; ts: string; channel: string; seconds?: number };
export type Line = { key: string; members: LogEvent[]; step?: string };
export type Item = { kind: 'step'; key: string; step: Step; count: number; open: boolean } | { kind: 'group'; key: string; line: Line; count: number; open: boolean; depth: number } | { kind: 'line'; key: string; line: Line; nested: boolean; depth: number };
/** "Mostrar só isso" / "Esconder isso" on a field of the detail: one value of one field, kept as a removable chip. */
export type FacetKey = 'level' | 'origin' | 'status' | 'method' | 'host' | 'code' | 'source';
export type Facet = { key: FacetKey; value: string; mode: 'only' | 'hide' };
export type LogFilter = { levels: ReadonlySet<string>; origins: ReadonlySet<string>; needle: string; facets?: readonly Facet[]; native?: boolean };
export type Http = { method: string; status: string; path: string; query: string; ms?: string };
