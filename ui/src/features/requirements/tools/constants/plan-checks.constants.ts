import { DEPENDENCY_DOWNLOAD } from '../../../../../../src/contexts/toolchain/domain/check-copy.constants.mjs';
/** Plan checks that map to a catalog item. */
export const planCodes: Record<string, string> = { node: 'NODE_REQUIRED', registry: 'REGISTRY_ACCESS_REQUIRED', disk: 'DISK_SPACE_REQUIRED' };
/** Titles of the plan checks, shared by the new session and the project requirements. */
export const checkTitles: Record<string, string> = {
  branch: 'Código-fonte', node: 'Node do projeto', registry: DEPENDENCY_DOWNLOAD, config: 'Configuração do ambiente',
  stage: 'Ambiente', workspace: 'Preparação do app', remote: 'Outro projeto conectado', platform: 'Plataforma',
  disk: 'Espaço em disco', port: 'Porta do servidor', device: 'Aparelho', toolchain: 'Ferramentas de build',
};
