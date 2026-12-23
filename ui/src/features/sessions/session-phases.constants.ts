export const LINKED_STEP: [string, string[]] = ['Projetos ligados', ['PHASE_LINKED_START', 'PHASE_LINKED_PROVIDER', 'PHASE_LINKED_WAIT']];
export const PHASE_STEPS: [label: string, codes: string[]][] = [
  ['Copiar código', ['PHASE_STAGE_SOURCE']],
  ['Dependências', ['PHASE_NODE_INSTALL', 'PHASE_DEPENDENCIES']],
  ['Preparar', ['PHASE_CONFIG', 'PHASE_JDK_INSTALL', 'PHASE_BUILD', 'PHASE_BUILD_REUSED', 'PHASE_ARTIFACT']],
  ['Iniciar', ['PHASE_SERVER', 'PHASE_DEVICE', 'PHASE_INSTALL', 'PHASE_FIRST_REQUEST']],
];
