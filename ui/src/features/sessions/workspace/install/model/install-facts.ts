import { type InstallOperation } from '../../../../../../../src/contexts/installs/domain/install-operation.mjs';
import { platformName } from '../../facts/model/fact-text';
import type { RowView } from '../../facts/types/session-facts.types';
import { formatDuration } from '../../../shared/time/model/elapsed';

const when = (at: string) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

/** What is known of an install, for the saved logs: the same fields the screen shows, plus where it came from, when it began and how long it took. */
export function aboutOf(operation: InstallOperation, row: RowView): [string, string][] {
  const { source } = operation;
  const end = ['DONE', 'FAILED', 'CANCELLED', 'UNKNOWN'].includes(operation.state) ? new Date(operation.updatedAt).getTime() - new Date(operation.createdAt).getTime() : NaN;
  return ([['Projeto', row.label], ['Versão', row.version], ['Plataforma', platformName(row.platform)], ['Aparelho', row.device],
    ['Origem', source.kind === 'branch' ? `Branch ${source.ref ?? ''}`.trim() : `Arquivo ${source.name ?? ''}`.trim()], ['Commit', source.commit ?? ''],
    ['Início', when(operation.createdAt)], ['Duração', Number.isNaN(end) ? '' : formatDuration(end)], ['Identificador da instalação', operation.id]] as [string, string][]).filter(([, value]) => value);
}
