import type { Row } from '../types/project-requirements.types';

/** The verification in one sentence; `warned` counts what is said outside the rows and may still stop the app. */
export function summaryOf(failure: string, rows: Row[] | null, pending: Row[], unverified: number, warned = 0) {
  if (failure) return 'Não foi possível verificar';
  if (rows === null) return 'Verificando…';
  const warnings = pending.length + warned;
  if (warnings === 0) return unverified ? 'Verificando o projeto…' : 'Pronto para rodar';
  if (pending.some(row => row.status === 'missing')) return 'Ainda não dá para rodar';
  return `Pronto para rodar, com ${warnings === 1 ? 'um aviso' : `${warnings} avisos`}`;
}
