import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../projects/application/contract/project-contract.mjs';
import { contractProblemText } from '../../../projects/domain/contract-problems.mjs';
import { DEPENDENCY_DOWNLOAD } from '../../../toolchain/domain/check-copy.mjs';

const KNOWN_CODES = new Set([
  'ADAPTER_NOT_INSTALLED', 'PROJECT_WEB_UNSUPPORTED', 'PACKAGE_LAYOUT_UNSUPPORTED', 'MANIFEST_INVALID', 'REGISTRATION_INVALID', 'SOURCE_MODE_INVALID', 'SOURCE_REF_REQUIRES_REF_MODE',
  'GIT_REF_INVALID', 'GIT_REFERENCE_UNAVAILABLE', 'BRANCH_REMOTE_UNREACHABLE', 'BRANCH_REMOTE_ACCESS_DENIED', 'BRANCH_REMOTE_NOT_ALLOWED', 'BRANCH_REMOTE_ADDRESS_INVALID', 'BRANCH_NOT_FOUND', 'BINARY_NOT_FOUND',
  'NODE_VERSION_UNRESOLVED', 'NODE_RUNTIME_MISSING', 'STAGE_UNSUPPORTED', 'PLATFORM_UNSUPPORTED',
  'CONFIG_INVALID', 'SECRET_STORAGE_UNAVAILABLE', 'REGISTRY_AUTH_MISSING', 'REGISTRY_UNREACHABLE',
  'DISK_LOW', 'DISK_SPACE_CRITICAL', 'DISK_BUDGET_INSUFFICIENT', 'PORT_IN_USE', 'CONTRACT_DRIFT',
  'GIT_ARCHIVE_FAILED', 'GIT_ARCHIVE_UNSAFE', 'PATH_ESCAPE', 'PREFLIGHT_STALE', 'RUNNER_SOURCE_UNVERIFIABLE', 'AVD_IMAGE_MISSING', 'PROJECT_CONTRACT_INVALID', 'PIPELINE_SCRIPT_MISSING', 'PROJECT_PLATFORM_NOT_CONFIGURED', 'ANDROID_FLAVOR_REQUIRED', 'IOS_SCHEME_REQUIRED',
]);

export const pending = message => ({ status: 'pending', message });
export const issue = (code, message, status = 'blocked') => ({ status, code, message });

const CHECK_LABELS = { branch: 'Versão do código', node: 'Node', registry: DEPENDENCY_DOWNLOAD, config: 'Configuração', stage: 'Ambiente',
  workspace: 'Dependências', remote: 'Outro projeto', platform: 'Plataforma', disk: 'Disco', port: 'Porta' };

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
