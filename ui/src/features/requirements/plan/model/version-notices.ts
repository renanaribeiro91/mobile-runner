import type { VersionNotice } from '../types/version-notices.types';

const isNotice = (value: unknown): value is VersionNotice => {
  const { code, severity, message } = (value && typeof value === 'object' ? value : {}) as Partial<VersionNotice>;
  return typeof code === 'string' && (severity === 'info' || severity === 'warn') && typeof message === 'string';
};
/** The version notices of a plan, what may stop the app first. */
export const noticesOf = (items: readonly unknown[]): VersionNotice[] => items
  .flatMap(item => { const notices = (item as { notices?: unknown } | null)?.notices; return Array.isArray(notices) ? notices.filter(isNotice) : []; })
  .sort((a, b) => Number(b.severity === 'warn') - Number(a.severity === 'warn'));
