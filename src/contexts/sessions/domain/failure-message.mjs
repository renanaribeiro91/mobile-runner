import { devicePaths } from '../../../shared/domain/device-paths.mjs';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { registryFailure } from '../../toolchain/domain/check-copy.mjs';

const configPartNames = { plan: 'opções da sessão (ambiente, plataforma, aparelho, Live Reload) ou a versão do código', commitSha: 'versão do código',
  dependencyKey: 'dependências (package.json, lista fixa, Node ou registro npm)', configDigest: 'configuração do ambiente',
  runnerSourceHash: 'código do próprio Runner (atualizado durante o início)', sourceGraph: 'arquivos do projeto lidos na verificação', contract: 'arquivo do projeto (.mobile-runner.json)', profile: 'scripts do ambiente (.mobile-runner.json)' };

/** One plain sentence for the session log; details carry only names, never values. */
export function failureMessage(error) {
  if (error?.code === 'PREFLIGHT_STALE') {
    const changed = (error.details?.changed ?? []).map(part => configPartNames[part] ?? part.replace(/^value:/, 'valor ').replace(/^file:/, 'arquivo local '));
    if (error.details?.changed?.includes('plan')) return `O projeto mudou depois da verificação: mudaram as ${configPartNames.plan}. Inicie de novo.`;
    return changed.length ? `Mudou depois da verificação: ${changed.join(', ')}. Inicie de novo.`
      : 'O projeto mudou depois da verificação. Inicie de novo.';
  }
  const known = failureHints[error?.code];
  if (known) return known(error.details ?? {});
  const tool = typeof error?.details?.tool === 'string' ? ` (${error.details.tool})` : '';
  return `A sessão parou${tool}. Veja as linhas anteriores do log para a causa.`;
}

const safe = value => typeof value === 'string' && /^[\w.@:+<>=^~ -]{1,80}$/.test(value) ? value : '';

// The failures people hit most, each with what to do next; details carry names and versions only.
export const failureHints = {
  NODE_RUNTIME_MISSING: d => `O Node que o projeto usa${safe(d.version) ? ` (${safe(d.version)})` : ''} não está instalado. Instale o Node e inicie de novo.`,
  TOOLCHAIN_MISSING: d => `Falta uma ferramenta${safe(d.tool) ? `: ${safe(d.tool)}` : ''}. Instale-a e tente de novo.`,
  REGISTRY_UNREACHABLE: () => `${registryFailure().message} As dependências desta versão ainda não foram baixadas.`,
  REGISTRY_AUTH_MISSING: () => 'O registro npm recusou o acesso. Informe o token em Ajustes.',
  DISK_SPACE_CRITICAL: () => 'Pouco espaço em disco. Libere espaço em Ajustes e tente de novo.',
  MFE_START_FAILED: d => {
    const how = typeof d.exitSignal === 'string' && safe(d.exitSignal) ? `sinal ${d.exitSignal}` : Number.isInteger(d.exitCode) ? `código ${d.exitCode}` : '';
    if (!how) return 'O servidor do projeto não ficou pronto. Confira o log da sessão e tente de novo.';
    return `O servidor do projeto encerrou (${how}) antes de ficar pronto. ${d.explained ? 'A última linha do log mostra o motivo.' : 'O projeto não escreveu o motivo no log; rode o mesmo script na pasta do projeto para ver a saída completa.'}`;
  },
  PORT_IN_USE: d => typeof d.conflict === 'string' ? d.conflict : `A porta${safe(String(d.port ?? '')) ? ` ${d.port}` : ''} está ocupada. Encerre o programa que a usa e inicie de novo.`,
  DEVICE_UNREACHABLE: () => 'Nenhum aparelho disponível. Ligue um emulador ou simulador, ou conecte o aparelho, e escolha-o em Nova sessão.',
  AVD_IMAGE_MISSING: () => 'O aparelho virtual não tem o sistema instalado. Instale o emulador Android.',
  DEVICE_BOOT_TIMEOUT: d => `O emulador ou simulador parou ${({ start: 'ao ser iniciado, antes de aparecer para o Runner', listed: 'depois de aparecer, antes de começar a ligar o sistema', boot: 'ao ligar o sistema Android', animation: 'na animação de abertura do Android', simulator: 'ao ligar o sistema do iPhone' })[d.stage] ?? 'ao ligar'} e não avançou por alguns minutos. Feche-o, abra-o uma vez pelo Android Studio ou Xcode e tente de novo.`,
  DEVICE_BOOT_FAILED: () => 'O emulador ou simulador não ligou. Abra-o uma vez pelo Android Studio ou Xcode e tente de novo.',
  APP_INSTALL_FAILED: () => 'O aparelho recusou a instalação. Confira espaço no aparelho e, no iPhone, o Modo Desenvolvedor e a confiança no computador.',
  DEVICE_STORAGE_FULL: () => 'O aparelho está sem espaço para instalar o app. Libere espaço no aparelho e tente de novo.',
  ANDROID_PROFILE_NOT_FOUND: d => d.profile === 'work'
    ? 'Este aparelho não tem perfil de trabalho. Escolha o perfil pessoal em Nova sessão.'
    : d.profile === 'personal' ? 'Não foi possível achar o perfil pessoal do aparelho. Escolha o perfil de trabalho.' : 'O perfil de usuário escolhido não existe neste aparelho. Escolha outro perfil em Nova sessão.',
  ANDROID_PROFILE_PAUSED: () => 'O perfil de trabalho está pausado. Ative o perfil de trabalho no aparelho (Configurações ou o app de trabalho) e tente de novo.',
  ANDROID_PROFILE_NOT_RUNNING: d => `O ${d.profile === 'work' ? 'perfil de trabalho' : 'perfil escolhido'} não iniciou ou está bloqueado. Desbloqueie o aparelho, ative o perfil de trabalho e tente de novo.`,
  ANDROID_INSTALL_RESTRICTED: d => `A política do aparelho bloqueia instalar por cabo${d.profile === 'work' ? ' no perfil de trabalho' : ''}. Peça liberação à TI${d.profile === 'work' ? ' ou escolha o perfil pessoal' : ''}; no aparelho, confira também Instalar via USB nas Opções do desenvolvedor.`,
  ANDROID_INSTALL_VERIFICATION: () => 'O Android recusou o app na verificação de segurança (Play Protect ou política da empresa). Peça liberação à TI ou desative a verificação de apps via USB nas Opções do desenvolvedor.',
  ANDROID_INSTALL_SIGNATURE_MISMATCH: () => 'O aparelho já tem este app instalado com outra assinatura. Desinstale o app no aparelho e tente de novo.',
  ANDROID_INSTALL_DOWNGRADE: () => 'O aparelho tem uma versão mais nova deste app e o Android não aceita voltar para a anterior. Desinstale o app no aparelho ou escolha uma versão mais nova do código.',
  ANDROID_INSTALL_NO_COMPATIBLE_ABI: () => 'Este app não tem versão para o processador do aparelho. Escolha uma compilação compatível (arm64 para aparelhos, x86_64 para emuladores).',
  IOS_DEVELOPER_MODE_OFF: () => `O Modo Desenvolvedor está desligado no iPhone. Ative em ${devicePaths.iphoneDeveloperMode}, reinicie o aparelho e tente de novo. Se a opção não aparece, o MDM da empresa pode bloqueá-la: fale com a TI.`,
  IOS_DEVELOPER_APP_UNTRUSTED: () => `O iPhone não confia no desenvolvedor deste app. Abra ${devicePaths.iphoneTrustApp}, toque no seu perfil de desenvolvedor e escolha Confiar. Se a empresa bloqueia isso, fale com a TI.`,
  IOS_DEVICE_NOT_TRUSTED: () => `O iPhone não confia neste computador. ${devicePaths.iphoneTrustComputer}; depois tente de novo.`,
  IOS_DEVICE_LOCKED: () => 'O iPhone continuou bloqueado por 5 minutos. Desbloqueie o aparelho, mantenha a tela ligada e tente de novo.',
  ANDROID_DEVICE_LOCKED: () => 'O aparelho continuou bloqueado por 5 minutos. Desbloqueie a tela, mantenha-a ligada e tente de novo.',
  IOS_INSTALL_BLOCKED_MDM: () => 'Uma política de MDM ou perfil de configuração bloqueia instalar apps de desenvolvedor neste iPhone. Peça liberação à TI ou use um iPhone sem restrição.',
  APP_CRASHED: d => d.cause ? `O app fechou logo depois de abrir. Causa: ${d.cause}` : 'O app fechou logo depois de abrir e o aparelho não registrou a causa. Abra o app pelo aparelho para ver o erro.',
  NATIVE_PROJECT_MISSING: d => `A pasta ${d.platform === 'ios' ? 'ios/' : 'android/'} não existe nesta versão do código. Escolha uma versão que tenha o projeto nativo ou configure no .mobile-runner.json um script que o gere.`,
  STAGE_UNSUPPORTED: () => 'Nenhuma variante do Android corresponde a este ambiente. Escolha o flavor deste ambiente no .mobile-runner.json.',
  PROJECT_CONTRACT_INVALID: d => `O arquivo do projeto (.mobile-runner.json) é inválido${Number.isInteger(d.line) ? ` na linha ${d.line}` : ''}${/^[\w.[\]-]{1,120}$/.test(d.field) ? ` (${d.field})` : ''}. Corrija-o no repositório do app.`,
  REMOTE_LINK_UNVERIFIED: () => 'Não foi possível confirmar a ligação com o outro projeto. Confira o projeto e tente de novo.',
  REMOTE_LINK_DUPLICATE: () => 'Dois projetos ligados atendem o mesmo item de requires do app. Deixe só um para cada.',
  REMOTE_LINK_PROVIDER_ENVIRONMENT: d => `${d.provider} tem mais de um ambiente Web, ou nenhum. Deixe só um no arquivo dele para o Runner saber qual iniciar.`,
  // provider and reason are the Runner's own sentences (a display name and a failureMessage), never project output.
  LINKED_PROVIDER_FAILED: d => `Não foi possível iniciar ${d.provider}, que este app usa: ${d.reason}`,
};

export const providerFailure = (name, error) => new RunnerError('LINKED_PROVIDER_FAILED', { provider: name,
  reason: `${failureHints[error?.code] || !errorMessages[error?.code] ? failureMessage(error) : errorMessages[error.code]}${typeof error?.details?.cause === 'string' ? ` Causa: ${error.details.cause}` : ''}` });
