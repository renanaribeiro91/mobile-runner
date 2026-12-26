import { REMOTE_PROBLEMS } from '../../../../source/infrastructure/git/sources/git-sources.constants.mjs';
import { COMMIT_DATE, STALE_REASON } from './branch-report.constants.mjs';

const commits = count => `${count} ${count === 1 ? 'commit' : 'commits'}`;
/** The branch could not be refreshed from the server: says which version runs instead, so the person knows what they are testing. */
const staleBranchMessage = (branch, source) => `Não foi possível atualizar a ${branch} do servidor (${STALE_REASON[source.remoteProblem]}). Vai rodar a última versão baixada: ${source.sha.slice(0, 7)}, de ${new Date(source.lastCommit.committedAt).toLocaleString('pt-BR', COMMIT_DATE).replace(',', ' às')}. Para tentar a mais recente, clique em Verificar.`;
const divergedMessage = split => `A branch local está${split ? ` ${commits(split.ahead)} à frente e ${commits(split.behind)} atrás do remoto` : ' em outro caminho que o remoto'}; vou usar a local. Para usar o remoto, atualize a branch na pasta do projeto.`;

export function branchReport({ gitSource, selection }) {
  const warnings = [
    ...(gitSource.offline ? [staleBranchMessage(selection.ref ?? gitSource.branch, gitSource)] : []),
    ...(gitSource.resolution === 'diverged' ? [divergedMessage(gitSource.split)] : []),
  ];
  if (!warnings.length) return { status: 'ok', quiet: true, message: 'Código encontrado.' };
  return { status: 'warn', ...(gitSource.offline ? { code: REMOTE_PROBLEMS[gitSource.remoteProblem] } : {}), message: warnings.join(' ') };
}
