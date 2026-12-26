export type Control = { id: string; label: string; ops: { kind: string; op: string; params?: Record<string, unknown> }[]; shows?: string; hint?: string; ask?: 'confirm'; param?: string; params?: string[] };
export type Row = { id: string; label: string; type: 'segments' | 'actions'; danger?: boolean; controls: Control[] };
export const ENVIRONMENT_PANEL: { id: string; title: string; rows: Row[] }[];
export const ENVIRONMENT_PERMISSIONS: Record<'web' | 'android' | 'ios', [string, string][]>;
export const ENVIRONMENT_FIELDS: Record<'place' | 'unplace' | 'grant' | 'revoke' | 'reset', Control>;
