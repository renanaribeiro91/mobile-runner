import { targetFor } from '../../../requirements/tools/model/install-target';
import type { InstallTarget } from '../../../requirements/tools/types/install-tool.types';
import { checkTitles, planCodes } from '../../../requirements/tools/constants/plan-checks.constants';
import type { PrerequisiteLink } from '../../../requirements/tools/types/prerequisites.types';
import type { Preflight } from '../../choice/types/session-choice.types';
import { codePattern } from '../constants/plan-report.constants.ts';
import type { Check } from '../types/plan-report.types';

const statusLabels: Record<string, string> = { OK: 'Pronto', READY: 'Pronto', WARN: 'Atenção', BLOCKED: 'Falta', MISSING: 'Falta', ERROR: 'Falta', PENDING: '' };

export function parseReport(value: unknown): Preflight | null {
  if (!value || typeof value !== 'object') return null;
  const report = value as Partial<Preflight>;
  if ((report.status !== 'READY' && report.status !== 'BLOCKED' && report.status !== 'INCOMPLETE') ||
      !Array.isArray(report.items) || (report.status === 'READY'
        ? typeof report.planDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(report.planDigest)
        : report.planDigest !== null && (typeof report.planDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(report.planDigest)))) return null;
  return { status: report.status, items: report.items, planDigest: report.planDigest ?? null,
    ...(typeof report.commitSha === 'string' && /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(report.commitSha) ? { commitSha: report.commitSha } : {}),
    ...(typeof report.appVersion === 'string' ? { appVersion: report.appVersion } : {}) };
}

export function installTarget(item: unknown, catalog: Map<string, PrerequisiteLink>): InstallTarget | null {
  const { id, version, action } = (item && typeof item === 'object' ? item : {}) as { id?: unknown; version?: unknown; action?: { kind?: unknown; installId?: unknown; version?: unknown } };
  if (action?.kind === 'install-tool' && typeof action.installId === 'string') return targetFor(action.installId, typeof action.version === 'string' ? action.version : undefined);
  return typeof id === 'string' && id ? targetFor(catalog.get(planCodes[id])?.installId, typeof version === 'string' ? version : undefined) : null;
}

/** What Ajustes fixes: tools, the Node version and a refused registry; a registry that does not answer is the network's matter. */
export const opensSettings = (code: string) => /^(TOOLCHAIN_|NODE_|REGISTRY_AUTH_MISSING)/.test(code);

export function checkOf(item: unknown, index: number): Check {
  const fields = item && typeof item === 'object' ? item as { code?: unknown; id?: unknown; status?: unknown; message?: unknown; what?: unknown; quiet?: unknown } : null;
  const rawCode = typeof item === 'string' ? item : fields?.code;
  const code = typeof rawCode === 'string' && codePattern.test(rawCode) ? rawCode : '';
  const id = typeof fields?.id === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{0,60}$/.test(fields.id) ? fields.id : '';
  const status = typeof fields?.status === 'string' && ['ok', 'warn', 'missing', 'blocked', 'pending', 'ready', 'error'].includes(fields.status)
    ? fields.status.toUpperCase() : '';
  // The core writes these messages itself (sanitized, no secret values); show them instead of a generic line.
  const message = typeof fields?.message === 'string' ? fields.message : '';
  return {
    item, index, code,
    title: checkTitles[id] ?? '',
    status: statusLabels[status] ?? '',
    state: (status === 'READY' ? 'OK' : status).toLowerCase(),
    explanation: status === 'OK' || status === 'READY' ? '' : message,
    what: typeof fields?.what === 'string' ? fields.what : '',
    quiet: fields?.quiet === true,
  };
}
