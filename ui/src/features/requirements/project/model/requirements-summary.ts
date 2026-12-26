import type { Row } from '../types/project-requirements.types';

/** The verification in one sentence. */
export function summaryOf(failure: string, rows: Row[] | null, pending: Row[], unverified: number) {
  if (failure) return 'Não foi possível verificar';
  if (rows === null) return 'Verificando…';
  if (pending.length === 0) return unverified ? 'Verificando o projeto…' : 'Pronto para rodar';
  if (pending.some(row => row.status === 'missing')) return 'Ainda não dá para rodar';
  return `Pronto para rodar, com ${pending.length === 1 ? 'um aviso' : `${pending.length} avisos`}`;
}
