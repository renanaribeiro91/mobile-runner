import type React from 'react';
import type { InstallTarget } from '../../tools/types/install-tool.types';

export type Repository = { id: string; manifest: { stages: Record<string, unknown>; platforms: Record<string, object | null>; variants: string[] } };
export type Row = { key: string; title: string; what?: string; quiet?: boolean; settings?: boolean; status: 'ok' | 'warn' | 'missing'; detail: string; code?: string | null; action?: React.ReactNode; target?: InstallTarget | null };
export type PlanItem = { id: string; status: string; message?: string; code?: string; version?: string; waiting?: boolean; what?: string; quiet?: boolean; action?: { kind?: string; installId?: string; version?: string } };
export type Target = 'config' | 'values';
export type ConfigureTarget = { tab: Target; stage?: string; key?: string };
