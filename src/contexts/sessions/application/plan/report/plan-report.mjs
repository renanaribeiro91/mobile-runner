import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../../projects/application/contract/reading/project-contract.constants.mjs';
import { contractProblemText } from '../../../../projects/domain/contract/contract-problems.mjs';
import { KNOWN_CODES, CHECK_LABELS } from './plan-report.constants.mjs';

export const pending = message => ({ status: 'pending', message });
export const issue = (code, message, status = 'blocked') => ({ status, code, message });

// Do not return exception messages: they may include commands, paths or secrets. Codes and names are safe.
export function diagnostic(id, error) {
  const label = CHECK_LABELS[id.split(':')[0]] ?? id;
  const code = KNOWN_CODES.has(error?.code) ? error.code : undefined;
  const version = error?.details?.version;
  if (code === 'NODE_RUNTIME_MISSING' && typeof version === 'string' && /^[<>=^~]*\d+(?:\.\d+){0,2}$/.test(version)) {
    return { status: 'blocked', code, version: version.replace(/^[<>=^~]+/, ''), message: `${label}: o projeto usa Node ${version}, que não está instalado.`,
      action: { kind: 'install-tool', installId: 'node', version: version.replace(/^[<>=^~]+/, ''), label: 'Instalar Node' } };
  }
  if (code === 'PROJECT_CONTRACT_INVALID') {
    const detail = error.details?.problem ? contractProblemText(error.details).slice(0, 400) : '';
    return { status: 'blocked', code, message: `O arquivo do projeto (${PROJECT_CONTRACT_FILE}) é inválido. ${detail}${detail ? ' ' : ''}Corrija-o no repositório do app.` };
  }
  if (code === 'REGISTRATION_INVALID' || code === 'RUNNER_SOURCE_UNVERIFIABLE') return { status: 'blocked', code, message: errorMessages[code] };
  const told = typeof error.details?.cause === 'string' && error.details.cause ? ` Causa: ${error.details.cause}` : '';
  if (code) return { status: 'blocked', code, message: `${errorMessages[code] ?? `${label}: não foi possível verificar. Tente de novo.`}${told}` };
  const cause = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(error.code) ? error.code : error?.name ?? 'Error';
  return { status: 'blocked', code: 'PLAN_CHECK_FAILED', cause, message: `${label}: não foi possível concluir a verificação (${cause}). Tente de novo; se continuar, envie os detalhes para o suporte.` };
}
