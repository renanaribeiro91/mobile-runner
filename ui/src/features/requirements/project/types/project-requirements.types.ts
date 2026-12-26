import type { InstallTarget } from '../../tools/types/install-tool.types';

export type Repository = { id: string; manifest: { stages: Record<string, unknown>; platforms: Record<string, object | null>; variants: string[] } };
/** How a line is solved from this screen: verify again, the guide, Ajustes, the variables or the project's file. */
export type RowFix = 'verify' | 'configure' | 'settings' | 'values' | 'config';
export type Row = { key: string; title: string; what?: string; quiet?: boolean; status: 'ok' | 'warn' | 'missing'; detail: string; code?: string | null; fix?: RowFix; target?: InstallTarget | null };
export type PlanItem = { id: string; status: string; message?: string; code?: string; version?: string; waiting?: boolean; what?: string; quiet?: boolean; action?: { kind?: string; installId?: string; version?: string } };
export type Target = 'config' | 'values';
export type ConfigureTarget = { tab: Target; stage?: string; key?: string };
