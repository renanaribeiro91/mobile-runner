export function appVersionOf(packageText: string | null | undefined): string | undefined;
export function codeLabel(parts: { ref?: string; local?: boolean; version?: string }): string;
export function sessionCode(session: { sourceMode?: string; ref?: string; commit?: { branch?: string }; appVersion?: string; commitSha?: string }): string;
export const kindLabels: Readonly<{ dev: string; branch: string; install: string }>;
export function kindLabel(item: { source?: { kind?: string }; intent?: { sourceMode?: string }; sourceMode?: string }): string;
export function sessionCodeParts(session: { sourceMode?: string; ref?: string; commit?: { branch?: string }; appVersion?: string; commitSha?: string }): { version: string; code: string };
export function installCodeParts(operation: { source: Record<string, any> }): { version: string; code: string };
export function startLine(parts: { ref?: string; project?: string; variant?: string; platform?: string; device?: string }): string;
