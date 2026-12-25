export type InstallLog = { at: string; state: string; severity: 'info' | 'warn' | 'error'; code?: string; message: string };
export type InstallOperation = { id: string; key: string; kind: 'branch' | 'file'; platform: 'android' | 'ios'; device: { id: string; name: string }; source: Record<string, any>; request: Record<string, any>; state: string; error?: string; errorDetail?: string; warning?: string; cleanupFailed?: boolean; installed?: Record<string, any>; log: InstallLog[]; createdAt: string; updatedAt: string };
export function isActive(operation: { state: string }): boolean;
export function openWarning(code: string | undefined): string;
export function sameRequest(a: InstallOperation, b: InstallOperation): boolean;
export function metBy(asked: Pick<InstallOperation, 'key' | 'kind' | 'request'>, operations: InstallOperation[]): { running: InstallOperation | null; last: InstallOperation | null };
