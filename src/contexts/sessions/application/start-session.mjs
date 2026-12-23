import { happenedAt } from '../../observation/domain/event-time.mjs';
import { routeObserveScript } from '../../observation/infrastructure/capture/page-bootstrap.mjs';
import { createReloadWatch, reloadLoopCause } from '../../source/domain/reload-loop.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, open, unlink, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { transition } from '../domain/run-session.mjs';
import { OWNER } from './session.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { ownedPath, inside, writePrivate } from '../../../shared/files/owned-paths.mjs';
import { listRepositories, forSourceMode, resolveRunProfile } from '../../projects/application/catalog.mjs';
import { installFor, planSession, resolveLinks, runningProvider } from './plan-session.mjs';
import { readContractText, readPackageText, readRevisionFile } from '../../projects/application/revision-files.mjs';
import { parseProjectContract, providedOutput, withContractNode, withContractEnvironments, withContractPlatforms, withProjectFields } from '../../projects/application/project-contract.mjs';
import { resolveProjectRun } from '../../projects/domain/project-run.mjs';
import { dirtyPaths, findCommit, inspectGitSource, isSecretPath, stageGitSource } from '../../source/infrastructure/git-sources.mjs';
import { installNodeRuntime, resolveNode } from '../../toolchain/infrastructure/node-runtime.mjs';
import { dependenciesCached, dependencyKey, ensureDependencies } from '../../source/infrastructure/deps-cache.mjs';
import { loadConfigurationContract, requiredFields } from '../../projects/infrastructure/config-contracts.mjs';
import { resolveConfiguration } from '../../projects/application/configuration.mjs';
import { readUserNpmrc, resolveRegistryUrl, tokenKeyFor, projectRegistryConfig, vaultTokenApplies } from '../../source/infrastructure/registry.mjs';
import { resolveCliSecrets } from '../../settings/infrastructure/secrets.mjs';
import { getSettings } from '../../settings/infrastructure/settings.mjs';
import { buildSigningTeam } from '../../devices/infrastructure/ios/signing-team.mjs';
import { reserveLoopbackPort } from '../../../shared/process/ports.mjs';
import { argumentVariables, serverVariables, startAngularMfeWeb } from '../../build/infrastructure/angular-mfe-web.mjs';
import { commandText, expandArguments, expandForSpawn, hasFixedPort } from '../../../shared/domain/pipeline.mjs';
import { fixedPortConflict } from './port-conflict.mjs';
import { runProjectSteps } from '../../projects/application/project-steps.mjs';
import { newEventId, releaseLogStore, sessionLogStore } from '../../observation/infrastructure/logs/log-store.mjs';
import { bodyBuffer, observedLog, requestRecord } from '../../observation/infrastructure/capture/web-events.mjs';
import { createConsoleGroups } from '../../observation/infrastructure/logs/console-groups.mjs';
import { createServiceWorkerGroup } from '../../observation/infrastructure/capture/service-worker-group.mjs';
import { dnsFailureWarning } from '../../device-route/infrastructure/dns-failure.mjs';
import { saveRequest } from '../../observation/infrastructure/logs/request-store.mjs';
import { startAppObserver } from '../../observation/infrastructure/capture/app-observer.mjs';
import { startControl } from '../../observation/infrastructure/logs/control.mjs';
import { processIdentity } from '../../../shared/files/runner-lock.mjs';
import { isUncertain } from '../../../shared/domain/session-states.mjs';
import { processesGone, stopProcesses } from '../infrastructure/session-processes.mjs';
import { androidToolchain, runNativeBuild } from '../../build/infrastructure/native-build.mjs';
import { collectArtifact } from '../../build/infrastructure/artifacts/collect.mjs';
import { once } from '../../../shared/domain/once.mjs';
import { appVersionOf } from '../../projects/domain/version-label.mjs';
import { registryFailure } from '../../toolchain/domain/check-copy.mjs';
import { appInstalled, appStatus, closeSimulatorWindow, crashCause, deviceFacts, deviceIdentity, ensureTarget, installAndLaunch, installApp, installStamp, isBlankPng, launchApp, listTargets, openSimulatorWindow, osVersion, reopenEmulatorWithWindow, restartEmulator, screenshot, shutdownTarget, simulatorBooted, simulatorWindowOpen, stillRunning, terminateApp, uninstallApp, reversePort, emulatorAttached, emulatorHasWindow, isPhysicalIos } from '../../devices/infrastructure/devices.mjs';
import { APP_STATUS_NOTICES } from '../domain/app-status.mjs';
import { monitorApp } from '../../devices/infrastructure/app-monitor.mjs';
import { changedConfigParts, computeConfigDigest, computeSessionPlanDigest, configDigestParts } from '../domain/plan-digest.mjs';
import { getPlanDigestKey } from '../infrastructure/plan-digest-key.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { startLiveSync } from '../../source/infrastructure/live-sync.mjs';
import { createRouteHttp } from '../../observation/infrastructure/capture/route-http.mjs';
import { portReleased } from '../../../shared/process/port-wait.mjs';
import { startShareProxy } from '../../device-route/infrastructure/share-proxy.mjs';
import { shareEntryPath } from '../../device-route/domain/share.mjs';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { chooseDeviceHost, hostDescription, hostKey, ipv6NameResolves, watchDeviceHost } from '../../device-route/infrastructure/device-host.mjs';
import { agentPage, createAgentRegistry } from '../../observation/infrastructure/inspector/agent-link.mjs';
import { bootWarning, consoleCause, webCryptoFailure } from '../../observation/domain/boot-failure.mjs';
import { isPackagedPhone, rememberPackagedPhone } from '../../installs/infrastructure/packaged-phones.mjs';
import { createPhaseClock } from '../../observation/application/phase-clock.mjs';
import { dropInstalledApp, forgetInstalledBuild, installedBuild, installedStamp, swapInstalledApp } from '../../installs/infrastructure/installed-apps.mjs';
import { startDnsFallback } from '../../device-route/infrastructure/dns-fallback.mjs';
import { startHostRoute } from '../../device-route/infrastructure/host-route.mjs';
import { interceptHosts } from '../../observation/infrastructure/capture/host-intercept.mjs';
import { endpointFor } from '../../../shared/domain/network-endpoint.mjs';
import { createBuildCache, nativeBuildKey } from '../../build/infrastructure/artifacts/build-cache.mjs';
import { nativeInputsDigest, xcodeToolchain } from '../../build/infrastructure/artifacts/native-inputs.mjs';
import { LIVE_RELOAD_CODES } from '../../source/domain/live-reload.mjs';
import { pointAppAtDevServer } from '../../source/infrastructure/live-reload.mjs';
import { assertInstallable } from '../../installs/domain/install-compat.mjs';
import { openWarning } from '../../installs/domain/install-operation.mjs';
import { readInstallable } from '../../build/infrastructure/native/package-info.mjs';
import { embedObserver } from '../../build/infrastructure/native/branch-observer.mjs';
import { startObserverEndpoint } from '../../observation/infrastructure/capture/observer-endpoint.mjs';
import { isStageName } from '../../../shared/domain/stage.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { caFile } from '../../toolchain/infrastructure/corporate-ca.mjs';
import { removeTree, rename } from '../../../shared/files/raw-fs.mjs';
import { devicePaths } from '../../../shared/domain/device-paths.mjs';

const sha = /^[a-f0-9]{40,64}$/;
const digest = /^[a-f0-9]{64}$/;
const sessionName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}$/;

export { computeSessionPlanDigest };

/** The message a stop request carries when the person asked for it (as the abort reason, or as the stop option): a project still starting then tells its consumers so. */
export const STOPPED_BY_YOU = 'stopped-by-you';

const FIRST_SCREEN_POLL_MS = 100;
const LIVE_RELOAD_ACCESS_MS = 12 * 60 * 60 * 1000;
const TUNNEL_CLOSE_MS = 3000;
const LIVE_RELOAD_PORT_OFFSET = 10000;
// A stable route port keeps the compiled app reusable; ephemeral dev ports fall back to any free port.
const remoteRequests = entry => entry.remoteProxies.reduce((total, proxy) => total + proxy.requests(), 0);
const routePort = port => (port + LIVE_RELOAD_PORT_OFFSET < 65536 ? port + LIVE_RELOAD_PORT_OFFSET : 0);

// A WebView paints a blank frame first: wait for a frame that is not blank and holds steady between two captures.
// shortcut: size heuristic (`isBlankPng`), not pixel analysis; upgrade if a splash is larger than 1/100 byte per pixel and the app takes long behind it.
export async function captureRendered(take, signal, { intervalMs = 3000, limitMs = 90000 } = {}) {
  let previous;
  for (const end = Date.now() + limitMs; Date.now() < end && !signal?.aborted;) {
    await new Promise(resolve => setTimeout(resolve, intervalMs));
    const png = await take().catch(() => null);
    if (!png) return false;
    const size = png.length < 24 || isBlankPng(png) ? undefined : png.length;
    if (size !== undefined && previous !== undefined && Math.abs(size - previous) <= previous * 0.02) return true;
    previous = size;
  }
  return false;
}

/** No LAN at all, or a LAN whose route a VPN diverts (the choice keeps the interface it found). */
const lanProblem = choice => choice.iface ? ['LAN_ROUTE_VIA_TUNNEL', errorMessages.LAN_ROUTE_VIA_TUNNEL] : ['DEVICE_LAN_MISSING', errorMessages.DEVICE_LAN_MISSING];

/** The code and message for why the device made no request, from the state of the network now; the generic advice only when nothing more is known. A cable never goes through the network: it has no network cause. */
export async function reachCause({ was, deviceHost, hostResolves }) {
  if (was?.kind === 'adb-reverse') return null;
  // The iPhone's tunnel never goes through the Mac's network either: silence there is the app's, or the tunnel's own (logged when it fails).
  if (was?.kind === 'ios-reverse') return ['DEVICE_NO_REQUESTS', errorMessages.DEVICE_NO_REQUESTS];
  const read = await deviceHost().catch(() => null);
  const now = read?.inconclusive ? null : read;
  if (now?.kind === 'none') return lanProblem(now);
  if (now && was && hostKey(now) !== hostKey(was)) return ['DEVICE_HOST_CHANGED', errorMessages.DEVICE_HOST_CHANGED];
  if (was?.kind === 'ipv6' && await hostResolves(was).catch(() => null) === false) return ['DEVICE_HOST_UNRESOLVED', errorMessages.DEVICE_HOST_UNRESOLVED];
  if (was?.kind === 'ipv6' && was.viaVpn) return ['DEVICE_NO_REQUESTS_VPN', errorMessages.DEVICE_NO_REQUESTS_VPN];
  return ['DEVICE_NO_REQUESTS', errorMessages.DEVICE_NO_REQUESTS];
}

/** What the log says when the folder sync cannot follow an edit: the change that needs a new start, the file it could not apply, the branch that changed. Nothing is dropped silently. */
export function liveIssueNotice({ eventCode, relative }) {
  if (eventCode === 'LIVE_SOURCE_BRANCH_CHANGED') return { code: eventCode, message: 'A pasta do projeto mudou de branch: o app continua na branch em que a sessão começou. Inicie de novo para usar a nova.' };
  const code = Object.hasOwn(errorMessages, eventCode) ? eventCode : 'LIVE_SYNC_FAILED';
  return { code, message: `${relative && !isSecretPath(relative) ? `${relative}: ` : ''}${errorMessages[code]}` };
}

const expandedSteps = (profile, variables) => profile?.steps?.map(argv => expandForSpawn(argv, variables));

/**
 * Facts every project script can read. The CI_* names match Ionic Appflow's predefined variables,
 * so a team script written for Appflow behaves the same here.
 */
export function runnerVariables(intent, sessionId, commitSha) {
  const ref = intent.ref ?? 'working-copy';
  return {
    MR_ENVIRONMENT: intent.stage, MR_PLATFORM: intent.platform, MR_VARIANT: intent.variant ?? '', MR_SESSION_ID: sessionId,
    MR_GIT_SHA: commitSha, MR_GIT_REF: ref,
    CI_PLATFORM: intent.platform, CI_GIT_COMMIT_SHA: commitSha, CI_GIT_REF: ref.replace(/^origin\//, ''),
    CI_GIT_REF_TYPE: 'branch', CI_BUILD_ID: sessionId, CI_AUTOMATED_BUILD: '0',
  };
}

/** What Android and iOS say when an app's own connection refuses the server's certificate. */
export const NATIVE_TRUST_REFUSED = /Trust anchor for certification path not found|PKIX path building failed|NSURLErrorServerCertificateUntrusted|NSURLErrorDomain.{0,20}-1202|certificate for this server is invalid/i;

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
const failureHints = {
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

function validatePlan(plan, intent, expected, previous) {
  // A plan that is no longer ready names the item that stopped it: the person sees that item's own reason, not a generic one.
  const stopped = Array.isArray(plan?.items) ? plan.items.find(item => !['ok', 'warn'].includes(item.status) && Object.hasOwn(errorMessages, item.code)) : undefined;
  if (stopped) throw new RunnerError(stopped.code, { item: stopped.id });
  requireCondition(plan?.status === 'READY' && digest.test(plan.planDigest) &&
    Array.isArray(plan.items) && plan.items.length > 0 &&
    plan.items.every(item => ['ok', 'warn'].includes(item.status)) &&
    plan.evidence && sha.test(plan.evidence.commitSha) &&
    digest.test(plan.evidence.dependencyKey) && digest.test(plan.evidence.configDigest), 'PREFLIGHT_NOT_READY');
  if (plan.planDigest !== expected || computeSessionPlanDigest(intent, plan.evidence) !== expected) {
    // Revalidation inside Start names what moved; the first check can only say the plan and the options disagree
    // (e.g. planning without --device and starting with it).
    const moved = previous ? ['commitSha', 'dependencyKey', 'configDigest', 'runnerSourceHash'].filter(key => plan.evidence[key] !== previous[key]) : [];
    throw new RunnerError('PREFLIGHT_STALE', { changed: moved.length ? moved : [previous ? 'sourceGraph' : 'plan'] });
  }
  return plan.evidence;
}

// The default is intentionally limited to contract-approved process-env inputs.
// A future materializer can replace this through explicit injection.
export async function materializeConfig({ manifest, intent, root, env, secretBridge,
  contractLoader, configurationResolver, signal, runProfile, expectedConfigDigest, expectedConfigParts }) {
  const contract = await contractLoader(manifest.id);
  const fields = requiredFields(contract, { ...intent, manifest });
  requireCondition(runProfile || fields.every(field => field.destination?.kind === 'process-env'), 'CONFIG_MATERIALIZER_UNAVAILABLE');
  const configuration = await configurationResolver({ manifest, contract, selection: intent, root, env, secretBridge });
  const values = Object.fromEntries(fields.filter(field => Object.hasOwn(configuration.values, field.key))
    .map(field => [field.key, configuration.values[field.key]]));
  const key = await getPlanDigestKey(root);
  if (runProfile) {
    // The project's scripts own their own materialization; they receive the values of the environment (a missing one is a plan warning).
    const configDigest = computeConfigDigest(contract, fields, values, runProfile, key);
    if (configDigest !== expectedConfigDigest) {
      throw new RunnerError('PREFLIGHT_STALE', { changed: changedConfigParts(expectedConfigParts, configDigestParts(contract, fields, values, runProfile, key)) });
    }
    signal?.throwIfAborted();
    return { configDigest, env: values, applied: Object.keys(values) };
  }
  const configDigest = computeConfigDigest(contract, fields, values, undefined, key);
  if (configDigest !== expectedConfigDigest) {
    throw new RunnerError('PREFLIGHT_STALE', { changed: changedConfigParts(expectedConfigParts, configDigestParts(contract, fields, values, undefined, key)) });
  }
  signal.throwIfAborted();
  return { configDigest, env: values };
}

const DEVICE_RESTARTS = {
  window: { start: 'Reiniciando o emulador com janela; o app é instalado de novo.', done: 'O emulador abriu com janela e o app voltou.' },
  headless: { start: 'Reiniciando o emulador sem janela; o app abre de novo.', done: 'O emulador voltou sem janela e o app abriu de novo.' },
  revive: { start: 'Ligando o aparelho de novo; o app abre de novo.', done: 'O aparelho ligou de novo e o app abriu.' },
};

/**
 * Per-core coordinator. A caller supplies a previously displayed planDigest;
 * the trusted planner must independently prove READY (it may answer from the plan the screen just showed).
 * A READY plan is rechecked before any workspace or session is created, and again after the variables from what Start itself read (commit, dependencies, variables).
 */
export function createSessionCoordinator({
  root = dataDir, env = process.env, secretBridge,
  planner = planSession, catalog = listRepositories, inspectSource = inspectGitSource,
  stageSource = stageGitSource, runtimeResolver = resolveNode, nodeInstaller = installNodeRuntime, observeApp = startAppObserver,
  fingerprintDependencies = dependencyKey, installDependencies = ensureDependencies,
  contractLoader = id => loadConfigurationContract(id, root), configurationResolver = resolveConfiguration,
  materializer = materializeConfig, runProfileResolver = resolveRunProfile,
  npmrcReader = readUserNpmrc, registryResolver = resolveRegistryUrl,
  reservePort = reserveLoopbackPort, portConflict = fixedPortConflict, adapter = startAngularMfeWeb,
  nativeBuilder = runNativeBuild, artifactCollector = collectArtifact, deviceHost = chooseDeviceHost, inspectorAgentSource = async () => '', hostResolves = ipv6NameResolves, startDns = startDnsFallback, startRoute = startHostRoute, deviceReachMs = 60000, firstScreenMs = 60000, networkPollMs = 5000, networkRecheckMs = 15000, appMonitorMs = 5000, pageStoppedMs = 8000, renderCheck = {}, routeHttpOptions = {}, shareProxy = startShareProxy, onChange = () => {}, firstScreenWatchMs = 500,
  devices = { appInstalled, appStatus, crashCause, deviceFacts, closeSimulatorWindow, deviceIdentity, emulatorAttached, emulatorHasWindow, ensureTarget, installAndLaunch, installApp, installStamp, launchApp, listTargets, openSimulatorWindow, osVersion, reopenEmulatorWithWindow, restartEmulator, screenshot, shutdownTarget, simulatorBooted, simulatorWindowOpen, stillRunning, terminateApp, uninstallApp, reversePort },
  startLinked, packageReader = readInstallable, onLocation = () => {}, onStep = () => {}, confirmReplace = async () => false,
  // The device control starts preparing as soon as the device is known, while the app still builds and installs.
  prepareControl = () => {},
  // A physical iPhone's route through the relay in the agent on it (the iPhone's `adb reverse`): `(sessionId, deviceId) => Promise<{ add(port), close() }>`, failing with why the agent could not run.
  openIosReverse = undefined,
  // The device came back after it was lost: the control and the screen of the window start again by themselves.
  onDeviceBack = () => {},
} = {}) {
  const sessions = new Map();
  // A linked project starts like any session (plan, then start) unless the host lists and announces it itself.
  const launchLinked = startLinked ?? (async intent => {
    const report = await planner(intent, { root, env, secretBridge });
    validatePlan(report, intent, report.planDigest);
    const id = randomUUID();
    const ready = start(intent, { planDigest: report.planDigest, id });
    ready.catch(() => {});
    return { id, ready };
  });
  // One start per provider project at a time: consumers that ask while it starts await the same one.
  const providerStarts = new Map();
  // The provider's session id is known before it is ready: a consumer records the link from then on, so stopping the provider warns who uses it from the first second.
  const providerLaunches = new Map();
  const checkRoot = () => requireCondition(path.isAbsolute(root) &&
    (path.resolve(root) === path.resolve(dataDir) || inside(path.resolve(dataDir), path.resolve(root))),
  'RUNNER_OWNERSHIP_REQUIRED');

  async function persist(entry) {
    entry.state = { ...entry.state, sequence: (entry.state.sequence ?? 0) + 1 };
    const snapshot = JSON.stringify(entry.state);
    const sequence = entry.state.sequence;
    // One write that failed is that write's problem: the next state is written all the same.
    entry.writes = entry.writes.catch(() => {}).then(async () => {
      await writePrivate(entry.root, `receipts/state-${String(sequence).padStart(8, '0')}.json`, snapshot);
      const temporary = await ownedPath(root, `sessions/${entry.id}/state-${randomUUID()}.tmp`);
      const target = await ownedPath(root, `sessions/${entry.id}/state.json`);
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(snapshot); await handle.sync(); await handle.close(); await rename(temporary, target); }
      catch (error) { await handle.close().catch(() => {}); throw error; }
      finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
    await entry.writes;
  }

  async function setState(entry, state, extra = {}) {
    entry.state = { ...entry.state, ...extra, state: transition(entry.state.state, state), updatedAt: new Date().toISOString() };
    await persist(entry);
    // Every failure leaves its cause as an error line, so "Ver erros" always shows why it stopped.
    if (entry.state.state === 'FAILED' && !(entry.failureLogged && entry.failureLogged === entry.state.reason)) await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id })
      .append({ channel: 'runner', severity: 'error', message: `${errorMessages[entry.state.reason] ?? errorMessages.SESSION_START_FAILED}${entry.state.reasonDetail ? ` Causa: ${entry.state.reasonDetail}` : ''}`, code: entry.state.reason ?? 'SESSION_START_FAILED', ts: entry.state.updatedAt }).catch(() => {});
    if (entry.state.state === 'STOPPED' || entry.state.state === 'FAILED') await releaseLogStore(entry.root, entry.id);
  }

  // Same state, new facts (an app delivered again while the session runs).
  async function persistExtra(entry, extra) {
    entry.state = { ...entry.state, ...extra, updatedAt: new Date().toISOString() };
    await persist(entry);
    // What changes inside a state (the app closed, its page stopped, Live Reload failed or recovered) reaches the window and the agent now, not at their next poll.
    try { onChange(entry.id); } catch { /* the window being gone does not stop the session */ }
  }

  async function closeControl(entry) {
    const control = entry.control;
    if (!control) return;
    entry.control = null;
    await control.stop();
    try { await unlink(await ownedPath(entry.root, 'control.json', { existing: true })); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  /** The route closes after its time limit: the session keeps running, so the device must be told it lost the app. */
  function routeExpired(entry) {
    if (!['RUNNING', 'APP_READY'].includes(entry.state.state)) return;
    void persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.expired }).catch(() => {});
    void entry.noteReach?.('warn', 'DEVICE_ROUTE_EXPIRED', errorMessages.DEVICE_ROUTE_EXPIRED);
  }

  // Device routes are LAN exposure: they close first and on every path, even when stopping the process fails.
  async function watchDeviceReach(entry, choice) {
    const note = (severity, code, message) => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id })
      .append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() }).catch(() => {});
    entry.noteReach = note;
    entry.hostChoice = choice;
    if (choice.kind === 'none') await note('warn', ...lanProblem(choice));
    else await note('info', 'DEVICE_HOST_CHOSEN', `Endereço do aparelho: ${hostDescription(choice)}${choice.kind === 'ipv6' ? (choice.viaVpn ? ', porque a VPN deste computador desvia o IPv4 da rede local' : ', porque este computador não tem endereço IPv4 de rede local') : ''}.`);
    if (choice.kind === 'ipv6') void hostResolves(choice).then(resolves => resolves === false && note('warn', 'DEVICE_HOST_UNRESOLVED', errorMessages.DEVICE_HOST_UNRESOLVED));
    // The silence only counts from the moment the app opens on the device, never during the build.
    entry.armReachWarning = () => {
      const proxy = entry.liveProxy;
      setTimeout(async () => {
        if (entry.liveProxy !== proxy || proxy.requests() !== 0 || entry.recovering) return;
        void reachCause({ was: entry.hostChoice, deviceHost, hostResolves }).then(cause => cause && note('warn', ...cause));
      }, deviceReachMs).unref();
    };
  }

  const seconds = since => { const total = Math.round((Date.now() - since) / 1000); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; };
  const waitFor = (promise, signal) => Promise.race([promise, new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);

  /**
   * The live session of a provider project in the chosen version: a running one is reused, otherwise the project starts
   * as a session of its own, next to any other version of it. `started` is true for the one start that created it, so only
   * that consumer offers to stop it.
   */
  async function ensureProvider({ repository, web, version }, signal, onSession = () => {}) {
    const key = `${repository.id}|${version.sourceMode}|${version.ref ?? ''}`;
    let flight = providerStarts.get(key), started = false;
    if (!flight) {
      const live = await runningProvider(root, repository.id, version);
      flight = providerStarts.get(key);
      if (!flight && live) { await onSession(live.id); return { session: live, started }; }
      if (!flight) {
        started = true;
        // A provider starts with its own defaults: its own links are not followed.
        flight = (async () => {
          const launching = launchLinked({ repositoryId: repository.id, stage: web.environment, platform: 'web', variant: web.variant, sourceMode: version.sourceMode, ...(version.ref ? { ref: version.ref } : {}) });
          providerLaunches.set(key, launching);
          const launched = await launching;
          // The failed provider's session holds the cause, so its id travels with the error to the consumer.
          const session = await launched.ready.catch(error => { throw Object.assign(error ?? new Error(), { providerSessionId: launched.id }); });
          requireCondition(typeof session.remoteUrl === 'string', 'MFE_START_FAILED');
          return session;
        })().finally(() => { providerStarts.delete(key); providerLaunches.delete(key); });
        providerStarts.set(key, flight);
        flight.catch(() => {});
      }
    }
    const launching = providerLaunches.get(key);
    if (launching) await waitFor(launching, signal).then(({ id }) => onSession(id), () => {});
    return { session: await waitFor(flight, signal), started };
  }

  const stateLinks = links => links.map(({ repositoryId, sessionId, startedHere, version, source = 'local', fallbackReason }) => ({ repositoryId, sessionId, startedHere, source, ...(fallbackReason ? { fallbackReason } : {}), ...version }));

  const providerFailure = (name, error) => new RunnerError('LINKED_PROVIDER_FAILED', { provider: name,
    reason: `${failureHints[error?.code] || !errorMessages[error?.code] ? failureMessage(error) : errorMessages[error.code]}${typeof error?.details?.cause === 'string' ? ` Causa: ${error.details.cause}` : ''}` });

  /** Links of a session: the providers it uses, each with the session serving it and whether this session started it. */
  async function linkProviders(entry, providers) {
    const signal = entry.controller.signal;
    signal.throwIfAborted();
    const starting = providers.filter(provider => !provider.running).map(provider => provider.repository.manifest.displayName);
    if (starting.length) await phase(entry, 'PHASE_LINKED_START', `Iniciando ${starting.length === 1 ? 'o projeto ligado' : 'os projetos ligados'}: ${starting.join(', ')}.`);
    // The providers do not depend on each other (a provider never follows its own links): they all start at once and the app waits for the slowest.
    const early = new Map();
    const links = await Promise.all(providers.map(async provider => {
      const name = provider.repository.manifest.displayName, since = Date.now();
      if (!provider.running) await phase(entry, 'PHASE_LINKED_PROVIDER', `${name}: iniciando…`);
      try {
        // The link is recorded as soon as the provider has a session: who uses it is known while the app still starts.
        const { session, started } = await ensureProvider(provider, signal, async sessionId => {
          early.set(provider.repository.id, { repositoryId: provider.repository.id, sessionId, startedHere: false, version: provider.version });
          await persistExtra(entry, { links: stateLinks([...early.values()]) });
        });
        await phase(entry, 'PHASE_LINKED_PROVIDER', started ? `${name}: pronto em ${seconds(since)}.` : `${name}: reaproveitado (já estava em execução).`);
        return { repositoryId: provider.repository.id, sessionId: session.id, startedHere: started, version: provider.version, remoteUrl: session.remoteUrl, input: provider.input };
      } catch (error) {
        if (signal.aborted) throw error;
        // The app still runs: without the link's variable it loads the provider's published address (its own default), and switching back to the person's code restarts only this server.
        const stopped = error?.name === 'AbortError' || sessions.get(error?.providerSessionId)?.stopRequested === true;
        const byYou = stopped && (error?.message === STOPPED_BY_YOU || sessions.get(error?.providerSessionId)?.stoppedByYou === true);
        await phase(entry, 'LINKED_PROVIDER_FAILED', stopped
          ? `${name} foi parado antes de ficar pronto. O app segue com ${name} publicado; para voltar ao seu código, inicie ${name} de novo e use "Voltar para o seu código" na sessão.`
          : `${failureMessage(providerFailure(name, error))} O app segue com ${name} publicado; depois de corrigir, use "Voltar para o seu código" na sessão.`, 'warn');
        return { repositoryId: provider.repository.id, sessionId: error?.providerSessionId, startedHere: true, version: provider.version, input: provider.input, source: 'published', fallbackReason: byYou ? STOPPED_BY_YOU : stopped ? 'stopped' : 'failed' };
      }
    }));
    entry.linked = links;
    entry.state = { ...entry.state, links: stateLinks(links) };
    await persist(entry);
    return links;
  }

  /**
   * Restarts only this session's server, in the same session, with the link's variable present (the provider's address: "own code") or absent (the app uses the
   * default of its own code: "published"). The code copy, dependencies, logs and the app on the device stay; the app on the device only reopens to load it again.
   * One switch at a time per session: the same request again waits for the one in progress.
   */
  async function switchLinkSource(entry, provider, source, reason) {
    const repositoryId = provider.repository.id, name = provider.repository.manifest.displayName, signal = entry.controller.signal;
    requireCondition(entry.hostLaunch, 'LINK_SWITCH_UNAVAILABLE');
    const current = entry.linked.find(item => item.repositoryId === repositoryId);
    // A provider that cannot start leaves the session exactly as it was.
    let ensured = null;
    if (source === 'local') {
      try { ensured = await ensureProvider(provider, signal); } catch (error) { throw signal.aborted ? error : providerFailure(name, error); }
    }
    const next = { ...current, source, fallbackReason: source === 'published' ? reason : undefined, ...(ensured ? { sessionId: ensured.session.id, remoteUrl: ensured.session.remoteUrl, startedHere: ensured.started || current.startedHere } : {}) };
    await phase(entry, 'PHASE_LINK_SWITCH', source === 'published' ? `${name}: usando o endereço publicado. Reiniciando só o servidor deste app.` : `${name}: voltando para o seu código. Reiniciando só o servidor deste app.`);
    try {
      await restartDevServer(entry, async context => {
        if (source === 'published') { delete context.env[next.input.variable]; await entry.closeBridge?.(repositoryId); }
        else context.env[next.input.variable] = entry.openBridge ? await entry.openBridge(next) : next.remoteUrl;
      });
      entry.linked = entry.linked.map(item => item.repositoryId === repositoryId ? next : item);
      await persistExtra(entry, { links: stateLinks(entry.linked) });
      await entry.reloadApp?.().catch(error => phase(entry, 'PHASE_LINK_SWITCH', `O servidor reiniciou, mas o app não reabriu sozinho: ${failureMessage(error)} Abra o app no aparelho.`, 'warn'));
      await phase(entry, 'PHASE_LINK_SWITCH', `${name}: servidor reiniciado.`);
    } catch (error) {
      if (signal.aborted || entry.stopRequested) throw error;
      await phase(entry, 'LINK_SWITCH_FAILED', failureMessage(error), 'error').catch(() => {});
      failRunning(entry, error?.code === 'PROCESS_STOP_FAILED', 'LINK_SWITCH_FAILED');
      await entry.exitCleanup;
      throw error;
    }
  }

  /** Stops this session's server and starts it again on the same port, after `change(context)` adjusted what it is started with (a link's address). */
  async function restartDevServer(entry, change) {
    const signal = entry.controller.signal;
    const { intent, profile, context } = entry.hostLaunch;
    // A native session's `process` is the app plus the server (it stops `devServer`): only the server is replaced there.
    const holder = entry.devServer ? 'devServer' : 'process';
    const old = entry[holder];
    old.superseded = true;
    const stopped = await old.stop();
    requireCondition(stopped?.status !== 'FAILED', 'PROCESS_STOP_FAILED');
    entry[holder] = null;
    await change(context);
    signal.throwIfAborted();
    const launched = await launchDevServer(entry, intent, profile, context, { samePort: old.port });
    entry[holder] = launched;
    signal.throwIfAborted();
    requireCondition(['REMOTE_HTTP_READY', 'HTTP_READY'].includes(launched.readiness) && typeof launched.stop === 'function' && launched.completed && typeof launched.completed.then === 'function', 'MFE_START_FAILED');
    failOnExit(entry, launched);
    return launched;
  }

  /**
   * The link of a running session to one provider. `local` (default) with the provider stopped starts it again (same single start per project) and the link follows it;
   * `published` and back restart only this session's server (`switchLinkSource`).
   */
  async function relink(id, repositoryId, source = 'local', reason = undefined) {
    const entry = sessions.get(id);
    requireCondition(entry?.providers && ['RUNNING', 'APP_READY'].includes(entry.state.state), 'SESSION_NOT_FOUND');
    requireCondition(['local', 'published'].includes(source) && [undefined, STOPPED_BY_YOU].includes(reason), 'ARGUMENT_INVALID');
    const provider = entry.providers.find(item => item.repository.id === repositoryId);
    requireCondition(provider, 'REMOTE_LINK_UNVERIFIED');
    const key = `${repositoryId}|${source}`;
    if (entry.switching) {
      requireCondition(entry.switching.key === key, 'LINK_SWITCH_BUSY');
      await entry.switching.promise;
      return { ...entry.state };
    }
    const link = entry.state.links.find(item => item.repositoryId === repositoryId);
    const was = link?.source ?? 'local';
    if (was === 'published' && source === 'published') {
      if (reason && link.fallbackReason !== reason) { entry.linked = entry.linked.map(item => item.repositoryId === repositoryId ? { ...item, fallbackReason: reason } : item); await persistExtra(entry, { links: stateLinks(entry.linked) }); }
      return { ...entry.state };
    }
    if (was === 'local' && source === 'local') {
      const { session, started } = await ensureProvider(provider, entry.controller.signal);
      entry.state = { ...entry.state, links: entry.state.links.map(item => item.repositoryId === repositoryId ? { ...item, sessionId: session.id, startedHere: started || item.startedHere } : item) };
      await persist(entry);
      return { ...entry.state };
    }
    const promise = switchLinkSource(entry, provider, source, reason).finally(() => { entry.switching = null; });
    entry.switching = { key, promise };
    await promise;
    return { ...entry.state };
  }

  // Every Android the adb sees (emulator, cable, wireless debugging) reaches this Mac through `adb reverse`: loopback is a secure context for the WebView and the route ignores the network and the VPN.
  // A physical iPhone reaches it through the relay of the Runner's agent on the phone when that runs (`ios-reverse`, loopback like adb reverse), else over the LAN.
  function deviceAudience(intent, target, choice) {
    const viaAdb = intent.platform === 'android';
    const audience = viaAdb ? 'android-adb-reverse' : choice?.kind === 'ios-reverse' ? 'ios-device-reverse' : target.physical ? 'physical-device' : 'ios-simulator';
    return { audience, viaAdb, physical: audience === 'physical-device' };
  }

  /** Where the device reaches this Mac: null for a Simulator (it shares the Mac's network), adb reverse for every Android, the iPhone's tunnel before its LAN. */
  async function hostFor(entry, intent, target) {
    if (intent.platform === 'android') return deviceHost({ usb: true });
    if (!target.physical) return null;
    return deviceHost({ reverse: () => iosReverseOf(entry, target) });
  }

  /** The session's tunnel to the iPhone, opened once: the agent starts for it (built the first time), and when it cannot run the log says why and the LAN is the way. */
  async function iosReverseOf(entry, target) {
    if (!openIosReverse) return false;
    entry.iosReverse ??= (async () => {
      await phase(entry, 'DEVICE_TUNNEL', 'Abrindo o túnel do iPhone até este computador pelo agente do aparelho (na primeira vez o agente é compilado, o que leva alguns minutos).');
      return openIosReverse(entry.id, target.id, { onState: state => void runnerNote(entry, state === 'down' ? 'warn' : 'info', state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK', errorMessages[state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK']) });
    })().catch(async error => {
      const reason = error?.details?.reason ?? error?.code ?? '';
      await runnerNote(entry, 'warn', 'IOS_REVERSE_UNAVAILABLE', `${errorMessages.IOS_REVERSE_UNAVAILABLE}${reason ? ` Motivo: ${reason}.` : ''}`);
      return null;
    });
    return Boolean(await entry.iosReverse);
  }

  /** A port of this Mac made reachable from the device over the channel of its route (adb reverse, the iPhone's tunnel); the undo, or null when the route is the network. */
  async function deviceRoute(entry, target, choice, port) {
    if (choice?.kind === 'adb-reverse') return reverse(entry, target.id, port);
    if (choice?.kind === 'ios-reverse') return (await entry.iosReverse).add(port);
    return null;
  }

  /**
   * A packaged (Branch) app carries an inert observer that reports to this endpoint while the session is open. Where the device cannot reach this Mac the app is built without it.
   * Port and token repeat between sessions of the same build (they are compiled into the app), so a build made for them is reused.
   */
  async function startBranchObserver(entry, intent, target, runProfile, context) {
    let choice = null, audience;
    try { choice = await hostFor(entry, intent, target); ({ audience } = deviceAudience(intent, target, choice)); endpointFor({ audience, port: 1, lanAddress: choice?.host }); } catch { return null; }
    const routes = await openRoutes(entry, intent, target, context, choice);
    const { endpoint, remoteUrls } = routes;
    const wanted = 41000 + ((parseInt(String(entry.state.planDigest).slice(0, 4), 16) || 0) % 20000);
    const known = await buildCache.find(nativeBuildKey({ inputs: (await entry.nativeInputsFor(false)).digest, liveAddress: observedAddress(audience, choice, wanted, remoteUrls) }));
    const observe = events => routed(entry, events);
    const reached = await startObserverEndpoint({ address: routes.bindOf(choice).address, port: wanted, onEvents: observe, ...(known?.liveToken ? { token: known.liveToken } : {}) }).catch(() => null);
    if (!reached) return null;
    if (choice?.kind === 'adb-reverse' || choice?.kind === 'ios-reverse') {
      const undo = await deviceRoute(entry, target, choice, reached.port).catch(() => null);
      if (!undo) { await reached.stop(); return null; }
      const stopEndpoint = reached.stop;
      reached.stop = async () => { await undo(); await stopEndpoint(); };
    }
    entry.observerEndpoint = reached;
    const described = at => ({ address: observedAddress(audience, at, entry.observerEndpoint.port, remoteUrls), token: entry.observerEndpoint.token, url: endpoint(entry.observerEndpoint.port).url.replace(/\/$/, entry.observerEndpoint.path) });
    // Over the LAN the Mac's network can change under the packaged app: the observer and the bridges listen at the new address (same port and token) for the build that follows.
    if (audience === 'physical-device') {
      entry.hostChoice = choice;
      entry.noteReach ??= (severity, code, message) => runnerNote(entry, severity, code, message);
      entry.rebindRoutes = async next => {
        const old = entry.observerEndpoint;
        entry.observerEndpoint = null;
        await old.stop().catch(() => {});
        await moveBridges(entry, routes, context, next);
        entry.observerEndpoint = await startObserverEndpoint({ address: routes.bindOf(next).address, port: old.port, onEvents: observe, token: old.token });
        entry.hostChoice = next;
        return described(next);
      };
    }
    return described(choice);
  }
  /** The linked projects' bridges listen at the new route's address (same port and token), and the app's variables that point at them are rewritten for the build that follows. */
  async function moveBridges(entry, routes, context, next) {
    routes.choice = next;
    entry.remoteProxies = await Promise.all((entry.remoteProxies ?? []).map(proxy => proxy.reopen(next)));
    routes.remoteUrls.length = 0;
    for (const link of entry.linked.filter(item => item.source !== 'published')) {
      const proxy = entry.remoteProxies.find(item => item.repositoryId === link.repositoryId);
      if (!proxy) continue;
      const bridged = routes.endpoint(routes.boundPort(proxy), proxy.remotePath).url;
      routes.remoteUrls.push(bridged);
      context.env[link.input.variable] = bridged;
    }
  }
  const observedAddress = (audience, choice, port, remoteUrls = []) => ['observed', audience, choice?.host ?? 'loopback', port, ...remoteUrls].join('|');

  async function closeRoutes(entry) {
    entry.stopHostWatch?.(); entry.stopHostWatch = null;
    const proxies = [entry.liveProxy, ...(entry.remoteProxies ?? []), entry.observerEndpoint];
    entry.liveProxy = null; entry.remoteProxies = []; entry.observerEndpoint = null;
    for (const proxy of proxies) await proxy?.stop().catch(() => {});
    const tunnel = entry.iosReverse; entry.iosReverse = null;
    // A tunnel still being opened (its agent may be building) closes when it is ready, without holding the end of the session.
    await Promise.race([Promise.resolve(tunnel).then(open => open?.close()).catch(() => {}), delay(TUNNEL_CLOSE_MS, undefined, { ref: false })]);
  }

  /** The names this Mac's DNS denied before, so the next sessions route them before the app's first request. */
  const routedFile = () => path.join(root, 'network', 'routed-hosts.json');
  const knownRouted = async () => { try { const list = JSON.parse(await readFile(routedFile(), 'utf8')); return Array.isArray(list) ? list.filter(name => typeof name === 'string') : []; } catch { return []; } };
  async function rememberRouted(host) {
    const list = await knownRouted();
    if (list.includes(host)) return;
    await mkdir(path.dirname(routedFile()), { recursive: true });
    await writeFile(routedFile(), JSON.stringify([...list, host].slice(-50)));
  }
  const onSimulator = (platform, deviceId) => platform === 'ios' && Boolean(deviceId) && !isPhysicalIos(deviceId);

  /**
   * A Simulator asks this Mac's DNS, which no per-device setting changes. Its WebView's own Web Inspector intercepts only the requests to the names that DNS does not know
   * and sends them to the session's loopback route, which fetches them from the public address: nothing changes on the Mac or in the app, and every other request goes straight.
   * Interception belongs to the page's target: it is armed on every page the app opens and on every new inspector connection.
   */
  async function routeHosts(entry, hosts) {
    entry.hostRoute ??= startRoute().catch(() => null);
    const route = await entry.hostRoute;
    if (!route) return null;
    for (const host of hosts) route.add(host);
    entry.routedUrl = route.original;
    const arm = async () => {
      const channel = entry.appObserver?.page?.();
      if (!channel) return;
      const subscribed = entry.interceptChannel === channel;
      entry.interceptChannel = channel;
      await interceptHosts(channel, route, { subscribed });
    };
    if (!entry.interceptWatcher) {
      entry.interceptWatcher = attached => { if (attached) void arm().catch(() => {}); };
      (entry.pageWatchers ??= new Set()).add(entry.interceptWatcher);
    }
    await arm();
    return route;
  }

  /** Names routed before on this Mac are armed as soon as the app's page attaches, before its first request: the app does not fail on them again. */
  async function routeKnown(entry, platform, deviceId) {
    if (!onSimulator(platform, deviceId)) return;
    const hosts = await knownRouted();
    if (hosts.length) await routeHosts(entry, hosts);
  }

  /** A name the DNS denied for the first time: routed from now on, remembered, and the app opens again so it loads what failed. */
  async function routeUnresolved(entry, host) {
    const device = entry.state.device;
    if (!onSimulator(entry.state.platform, device?.id) || !entry.appObserver?.page?.()) return false;
    if (!(await routeHosts(entry, [host]))) return false;
    await rememberRouted(host).catch(() => {});
    await runnerNote(entry, 'info', 'APP_HOST_ROUTED', `A DNS desta rede não conhece ${host}, que existe na internet: o Runner passou a buscá-lo pelo endereço público e abriu o app de novo.`);
    // The app opens again instead of the page reloading: a reload keeps the native side (a SQLite connection, plugins) while the page starts over, and the app fails on what already exists.
    const appId = entry.state.artifact?.appId;
    if (appId) {
      await devices.terminateApp(entry.state.platform, device.id, appId).catch(() => {});
      await devices.launchApp(entry.state.platform, device.id, appId, { signal: entry.controller.signal }).catch(() => {});
    }
    return true;
  }

  // An emulator the Runner boots asks only this local DNS (the emulator ignores any server after the first); it lives while the Runner is open.
  let dnsFallback = null;
  async function emulatorDns(intent) {
    if (intent.platform !== 'android') return [];
    dnsFallback ??= startDns().catch(() => null);
    return await dnsFallback ? ['127.0.0.1'] : [];
  }

    async function reportAppStatus(entry, status) {
    const [severity, code] = APP_STATUS_NOTICES[status];
    const back = status === 'OPEN' && entry.state.appStatus === 'DEVICE_LOST';
    await persistExtra(entry, { appStatus: status });
    await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity, code, message: errorMessages[code], ts: new Date().toISOString() }).catch(() => {});
    if (back) await deviceBack(entry);
  }

  /** A route over `adb reverse` dies with the connection (cable, emulator restart, wireless debugging): each one the session holds is applied again, which is the only way the app reaches this Mac after a reconnect. */
  async function reverse(entry, deviceId, port) {
    const undo = await devices.reversePort(deviceId, port);
    (entry.reversed ??= new Map()).set(port, deviceId);
    return async () => { entry.reversed?.delete(port); await undo(); };
  }

  async function deviceBack(entry) {
    for (const [port, deviceId] of entry.reversed ?? []) await devices.reversePort(deviceId, port).catch(() => {});
    await Promise.resolve(onDeviceBack(entry.id)).catch(() => {});
  }

  // The app's process runs but its page is gone (WebContent or WebView ended): a reload or a navigation brings the page back within moments, so only a loss that lasts says "stopped".
  function notePage(entry, attached, appRuns) {
    clearTimeout(entry.pageLostTimer); entry.pageLostTimer = null;
    if (attached) { if (entry.state.appStatus === 'PAGE_STOPPED') void reportAppStatus(entry, 'OPEN'); return; }
    entry.pageLostTimer = setTimeout(async () => {
      entry.pageLostTimer = null;
      if (entry.stopRequested || !['RUNNING', 'APP_READY'].includes(entry.state.state) || entry.state.appStatus !== 'OPEN') return;
      if ((await appRuns().catch(() => undefined)) === true) await reportAppStatus(entry, 'PAGE_STOPPED');
    }, pageStoppedMs);
    entry.pageLostTimer.unref?.();
  }

  // The app may still ask for its first screen after the deadline: the notice that it did not is then false, so the session says so at once.
  function watchLateFirstScreen(entry, deadlineAt) {
    entry.firstScreenTimer = setInterval(async () => {
      if (entry.stopRequested || !entry.liveProxy) { clearInterval(entry.firstScreenTimer); return; }
      const requests = entry.liveProxy.requests();
      if (!requests) return;
      clearInterval(entry.firstScreenTimer);
      await persistExtra(entry, { deviceRequests: requests, deviceLastRequestAt: entry.liveProxy.lastRequestAt() });
      await phase(entry, 'APP_FIRST_SCREEN_LATE', `O app pediu a primeira tela ${Math.max(1, Math.round((Date.now() - deadlineAt) / 1000))} s depois do prazo. O Live Reload está funcionando.`, 'info').catch(() => {});
    }, firstScreenWatchMs);
    entry.firstScreenTimer.unref?.();
  }

  async function release(entry) {
    clearInterval(entry.firstScreenTimer);
    clearTimeout(entry.pageLostTimer); entry.pageLostTimer = null;
    const observer = entry.appObserver; entry.appObserver = null; await observer?.stop().catch(() => {});
    const route = entry.hostRoute; entry.hostRoute = null; entry.interceptChannel = null; entry.routedUrl = null;
    if (entry.interceptWatcher) { entry.pageWatchers?.delete(entry.interceptWatcher); entry.interceptWatcher = null; }
    await route?.then(open => open?.stop()).catch(() => {});
    entry.appMonitor?.stop(); entry.appMonitor = null;
    await closeRoutes(entry);
    if (entry.live) { const live = entry.live; entry.live = null; await live.stop().catch(() => {}); }
    if (entry.reservation) {
      const reservation = entry.reservation;
      entry.reservation = null;
      await reservation.release();
    }
    await removeTree(await ownedPath(root, `sessions/${entry.id}/workspace`));
    for (const name of ['tool-home', 'tmp']) {
      await removeTree(await ownedPath(root, `sessions/${entry.id}/${name}`));
    }
    await releaseDevices(entry);
  }

  /** Virtual devices the Runner turned on, by id: the person's own (already on, or on by their hand) and physical ones never enter. */
  const poweredByRunner = new Set();
  const ensureDevice = async (entry, intent, signal) => {
    const target = await devices.ensureTarget(intent.platform, intent.device, { signal, dnsServers: await emulatorDns(intent) });
    (entry.deviceIds ??= new Map()).set(target.id, intent.platform);
    if (target.booted) poweredByRunner.add(target.id);
    if (target.offline) await phase(entry, 'EMULATOR_OFFLINE', 'O emulador está sem acesso à internet e o app vai se ver offline. Confira a conexão do Mac (Wi-Fi, VPN ou proxy) e inicie de novo.', 'warn');
    return target;
  };
  /**
   * The device starts turning on as soon as the session starts, beside the dependencies and variables; the control warms the moment it exists.
   * A failure waits for the step that needs the device, where the session fails with the cause as it always did.
   */
  function bootDeviceEarly(entry, intent) {
    entry.bootAbort = new AbortController();
    const signal = AbortSignal.any([entry.controller.signal, entry.bootAbort.signal]);
    entry.deviceBoot = (async () => {
      if (!(await devices.listTargets(intent.platform).catch(() => [])).length) return null;
      const since = Date.now();
      await phase(entry, 'DEVICE_BOOT', 'Ligando o aparelho enquanto o app é preparado.');
      const target = await ensureDevice(entry, intent, signal);
      if (!entry.install) prepareControl(entry.id, intent.platform, target.id);
      await phase(entry, 'DEVICE_BOOT', `${target.name} pronto em ${seconds(since)}.`);
      return target;
    })();
    entry.deviceBoot.catch(() => {});
  }
  /** The device the early start turned on, once; any later ask, or no early start, turns it on as before. */
  async function takeDevice(entry, intent, signal) {
    const early = entry.deviceBoot;
    entry.deviceBoot = null;
    return (early && await early) || ensureDevice(entry, intent, signal);
  }
  /** A session that failed lets the early start end first, so a device it turned on is released with the session. */
  async function settleDeviceBoot(entry) {
    entry.bootAbort?.abort();
    await entry.deviceBoot?.catch(() => {});
  }

  /** A session ending turns off the virtual device the Runner turned on for it, unless another session still runs on it. */
  async function releaseDevices(entry) {
    for (const [id, platform] of entry.deviceIds ?? []) {
      const shared = [...sessions.values()].some(other => other !== entry && !['STOPPED', 'FAILED', 'STOPPING', 'STOP_FAILED'].includes(other.state.state) && other.deviceIds?.has(id));
      if (shared || !poweredByRunner.delete(id)) continue;
      await devices.shutdownTarget?.(platform, id).catch(() => {});
    }
    entry.deviceIds = null;
  }

  const installOptions = (entry, target, signal, intent, onLocked) => ({ signal, androidUser: intent.androidUser, onLocked,
    onProgress: message => phase(entry, 'INSTALL_PROGRESS', message),
    confirm: request => confirmReplace({ ...request, deviceName: target.name }, signal) });
  /** What the clean install did, told once: the app reinstalled from scratch, or kept because the person did not allow erasing a store app, or an environment's app replaced by another's with the same id. */
  async function noteInstall(entry, intent, target, receipt, put) {
    if (put?.reinstalled) await phase(entry, 'APP_REINSTALLED', 'App reinstalado do zero (dados do app no aparelho apagados).');
    if (put?.kept) await phase(entry, 'APP_KEPT', `O app que já estava em ${target.name} ${put.kept === 'store' ? 'veio da loja' : 'não é uma versão de desenvolvimento'} e você não permitiu apagá-lo: o Runner instalou por cima e os dados dele foram mantidos.`, 'warn');
    entry.keptOnDevice = put?.kept;
    const stamp = await devices.installStamp?.(intent.platform, target.id, receipt.appId);
    const previous = await swapInstalledApp(root, target.id, receipt.appId, intent.stage, receipt.sha256, { user: intent.androidUser, stamp });
    if (previous && previous !== intent.stage) await phase(entry, 'APP_REPLACED_OTHER_ENVIRONMENT', `O app de ${previous} foi substituído pelo de ${intent.stage}: os dois usam a mesma identificação.`, 'warn');
  }

  /** The app a session put on the device leaves with it, unless the person kept what was there or another live session runs the same app on the same device. */
  async function removeInstalledApp(entry) {
    const app = entry.installedForSession;
    entry.installedForSession = undefined;
    if (!app || entry.keptOnDevice) return;
    const shared = [...sessions.values()].some(other => other !== entry && !['STOPPED', 'FAILED'].includes(other.state.state) && other.installedForSession?.device === app.device && other.installedForSession.appId === app.appId);
    if (shared) return;
    if (await devices.uninstallApp?.(app.platform, app.device, app.appId, { androidUser: app.user })) {
      await dropInstalledApp(root, app.device, app.appId, app.user);
      await phase(entry, 'APP_REMOVED', `O app foi removido de ${app.name}: ele depende do Runner e não fica no aparelho depois que a sessão para.`).catch(() => {});
    } else await phase(entry, 'APP_REMOVE_FAILED', `Não foi possível remover o app de ${app.name}. Remova-o pelo aparelho, se não for mais usar.`, 'warn').catch(() => {});
  }

  async function finalizeStop(entry) {
    if (entry.closing) return entry.closing;
    entry.closing = (async () => {
      if (entry.state.state === 'STOPPED') return entry.state;
      // What runs is ended even when this could not be written down: the end of the stop writes the state again.
      if (entry.state.state !== 'STOPPING') await setState(entry, 'STOPPING').catch(() => {});
      await closeRoutes(entry);
      try {
        // A retry reads what is left before asking the adapter again: a process that already died needs no second stop.
        const gone = entry.cleanupUncertain && await processesGone(entry.state);
        if (!gone && entry.process) {
          const exit = await entry.process.stop();
          requireCondition(exit?.status !== 'FAILED', 'PROCESS_STOP_FAILED');
        } else if (!gone && entry.cleanupUncertain) {
          await stopProcesses(entry.state.processOwner);
          requireCondition(await processesGone(entry.state), 'PROCESS_STOP_FAILED');
        }
        entry.cleanupUncertain = false;
        await removeInstalledApp(entry);
        await release(entry);
        await setState(entry, 'STOPPED', { reason: undefined, readiness: 'UNVERIFIED', appReady: 'UNVERIFIED' });
        await entry.swGroup?.flush(); await entry.observeStore?.close().catch(() => {}); entry.observeStore = undefined;
        entry.detach?.();
        await closeControl(entry);
        return entry.state;
      } catch (error) {
        entry.closing = null; // a stop that failed is tried again by the next one
        entry.cleanupUncertain = true;
        if (entry.state.state === 'STOPPING') await setState(entry, 'STOP_FAILED', { reason: 'PROCESS_STOP_FAILED' });
        throw error;
      }
    })();
    return entry.closing;
  }

  // Phase markers so the UI shows where a long Start is (first installs take minutes).
  const runnerNote = (entry, severity, code, message) => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() }).catch(() => {});

  async function phase(entry, code, message, severity = 'info', extra = {}) {
    void Promise.resolve(entry.onPhase?.({ code, message, severity })).catch(() => {});
    const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    const now = Date.now();
    try {
      // How long the previous step took, so a slow session says where the time went.
      const timing = (entry.phaseClock ??= createPhaseClock()).start(code, message, now);
      if (timing) await store.append({ channel: 'runner', severity: 'info', code: 'PHASE_TIMING', message: timing, ts: new Date(now).toISOString() });
      await store.append({ channel: 'runner', severity, code, ...(Array.isArray(message) ? { lines: message } : { message }), ...extra, ts: extra.ts ?? new Date(now).toISOString() });
    } finally { await store.close(); }
  }

  /** Closes the current step when its work ends, not when the next marker happens to come. */
  async function endPhase(entry) {
    const now = Date.now();
    const timing = entry.phaseClock?.stop(now);
    if (!timing) return;
    const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    try { await store.append({ channel: 'runner', severity: 'info', code: 'PHASE_TIMING', message: timing, ts: new Date(now).toISOString() }); } finally { await store.close(); }
  }

  const buildCache = createBuildCache(root);

  // A session that cannot go on frees everything it held and says why: the server exited, or a link switch could not restart it.
  /**
   * For a start that failed without a cause of its own: the last error a project tool wrote (its words, tagged with its source) during the step that failed.
   * Only the current step counts, so an error already fixed in an earlier step never becomes the cause.
   */
  async function stepToolCause(entry) {
    const events = await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id, reader: true }).query({}).catch(() => []);
    const step = events.findLastIndex(event => event.channel === 'runner' && /^PHASE_/.test(event.code ?? '') && event.code !== 'PHASE_TIMING');
    const said = events.slice(step + 1).findLast(event => event.channel === 'build' && event.severity === 'error' && event.source);
    return (said?.lines?.find(line => line.trim()) ?? said?.message)?.trim().slice(0, 300);
  }

  function failRunning(entry, cleanupFailed, reason) {
    entry.exitCleanup = (async () => {
      entry.cleanupUncertain = cleanupFailed;
      try {
        if (!cleanupFailed) await release(entry);
        else await closeRoutes(entry);
        await closeControl(entry);
      } catch { entry.cleanupUncertain = true; }
      entry.detach?.();
      await setState(entry, 'FAILED', { reason: entry.cleanupUncertain ? 'PROCESS_STOP_FAILED' : reason, readiness: 'UNVERIFIED' });
    })();
    void entry.exitCleanup.catch(() => {});
  }

  // A dev server that exits on its own fails the session and frees everything it held. One replaced by a link switch exits on purpose.
  function failOnExit(entry, launched) {
    launched.completed.then(result => {
      if (entry.stopRequested || entry.closing || launched.superseded) return;
      // Still starting (the app builds while its server runs): the start fails with the cause where it next checks, instead of reaching RUNNING without an app.
      if (entry.state.state === 'STARTING') { entry.devServerExited = true; return; }
      if (!['RUNNING', 'APP_READY'].includes(entry.state.state)) return;
      failRunning(entry, Boolean(result?.cleanupFailed), 'MFE_PROCESS_EXITED');
    }).catch(() => {});
  }

  async function launchDevServer(entry, intent, runProfile, { workspace, node, env, repository, projectContract }, { samePort, onReserved, background = false, signal = entry.controller.signal } = {}) {
    const declared = samePort ?? runProfile?.port ?? repository.manifest.devServer?.port;
    const fixed = Boolean(samePort) || hasFixedPort(runProfile?.command);
    try { entry.reservation = await reservePort(declared, { fixed }); }
    catch (error) {
      if (!fixed || error.code !== 'PORT_IN_USE') throw error;
      const conflict = await portConflict(root, declared);
      if (conflict.releaseMs && await portReleased(declared, { waitMs: conflict.releaseMs, signal })) entry.reservation = await reservePort(declared, { fixed });
      else throw new RunnerError('PORT_IN_USE', { port: declared, conflict: conflict.message });
    }
    signal.throwIfAborted();
    onReserved?.(entry.reservation.port);
    // Recorded before anything is spawned: a crash from here on leaves a session that may own processes.
    entry.state = { ...entry.state, ownsProcesses: true };
    await persist(entry);
    const variables = runProfile ? { ...env, ...serverVariables(entry.reservation.port) } : env;
    const expansion = runProfile ? { ...variables, ...argumentVariables(entry.reservation.port) } : variables;
    await runProjectSteps({ steps: expandedSteps(runProfile, expansion), workspace, sessionRoot: entry.root, node, env: variables, signal,
      log: (severity, code, message, extra) => phase(entry, code, message, severity, extra) });
    const since = Date.now();
    // Beside the app's build the server is not a step of its own: the build's time would be told as the server's.
    await phase(entry, background ? 'SERVER_STARTING' : 'PHASE_SERVER', runProfile ? `Executando: ${commandText(expandArguments(runProfile.command, expansion))}` : 'Iniciando o servidor de desenvolvimento.');
    const launched = await adapter({ manifest: repository.manifest, sessionRoot: entry.root,
      workspace, nodePath: node.nodePath, npmCliPath: node.npmCliPath, stage: intent.stage,
      ...(runProfile ? { command: runProfile.command } : {}),
      ...(runProfile && providedOutput(projectContract) ? { outputPath: providedOutput(projectContract).path } : {}),
      port: entry.reservation.port, portReservation: entry.reservation,
      // A cold Angular compile of a real MFE takes minutes: it waits as long as it keeps writing; 10 minutes of silence (never less than the old 5-minute total) or 60 minutes in all ends it.
      env: variables, signal, idleMs: 600000,
      onSpawned: async ({ guardianPid }) => {
        entry.spawned = true;
        const guardianStartedAt = await processIdentity(guardianPid).catch(() => null);
        if (!guardianStartedAt) return;
        entry.state = { ...entry.state, processOwner: { guardianPid, guardianStartedAt } };
        await persist(entry);
      },
      onStarted: async ({ pid, guardianPid }) => {
        const [startedAt, guardianStartedAt] = await Promise.all([
          processIdentity(pid), processIdentity(guardianPid),
        ]);
        requireCondition(startedAt && guardianStartedAt, 'PROCESS_OWNERSHIP_UNVERIFIED');
        entry.state = { ...entry.state, processOwner: { pid, startedAt, guardianPid, guardianStartedAt } };
        await persist(entry);
      },
    });
    if (background) await phase(entry, 'SERVER_READY', `O servidor do app ficou pronto em ${seconds(since)}.`);
    return launched;
  }

  // Working-copy mode: edits in the local source reach the isolated workspace, and the dev server reloads.
  async function startSourceSync(entry, intent, { repository, source }) {
    if (intent.sourceMode !== 'local') return;
    entry.live = await startLiveSync({ sourceRoot: repository.checkoutPath, sessionRoot: entry.root, workspace: 'workspace',
      workspaceDir: 'workspace', excludes: ['node_modules', 'dist', '.angular', '.git'], expectedGit: source,
      onIssue: async event => {
        const notice = liveIssueNotice(event);
        const key = `${notice.code}|${event.relative ?? ''}`;
        if ((entry.liveNotified ??= new Set()).has(key)) return;
        entry.liveNotified.add(key);
        await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn', ...notice, ts: new Date().toISOString() }).catch(() => {});
      } });
    // The workspace starts from the commit: what the folder already holds beyond it (edited and new files) goes in before the project's scripts run,
    // as in CI, so what they generate from it (an environment file filled from the variables) is never overwritten by the folder's copy. Never a secret file (`isSecretPath`).
    const pending = await dirtyPaths(repository.checkoutPath, 500).catch(() => null);
    if (!pending) await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn', code: 'LIVE_SOURCE_DIRTY_UNREAD',
      message: 'O Runner não conseguiu ler as alterações sem commit que já estavam na pasta. O app começa no último commit e passa a acompanhar o que você salvar daqui em diante.', ts: new Date().toISOString() }).catch(() => {});
    for (const relative of pending ?? []) {
      if (isSecretPath(relative) || !entry.live) continue;
      await entry.live.reconcile(relative).catch(error => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity: 'warn',
        ...liveIssueNotice({ eventCode: error?.code, relative }), ts: new Date().toISOString() }).catch(() => {}));
    }
  }

  /** How the device reaches this Mac, and the bridges through which it reaches the linked projects that run here: the same for a Live Reload app and for the packaged app the Runner falls back to. */
  async function openRoutes(entry, intent, target, context, choice) {
    const { audience, physical } = deviceAudience(intent, target, choice);
    const routes = { choice, peers: new Set(), hosts: new Set(), remoteUrls: [],
      // Loopback is a channel only this Mac and the device's channel reach (adb reverse, the iPhone's tunnel, the Simulator): the device's address tells nothing there.
      // What goes over the air to an iPhone travels compressed; adb reverse and the Simulator are already this Mac's speed.
      bindOf: host => physical ? { address: host.bind, compress: true, ...(host.host ? { advertise: host.host } : {}) } : { address: '127.0.0.1', trustedChannel: true, compress: host?.kind === 'ios-reverse' },
      boundPort: proxy => Number(new URL(proxy.url).port),
      endpoint: (port, urlPath) => endpointFor({ audience, port, path: urlPath, lanAddress: routes.choice?.host }) };
    // Dev servers may only listen on IPv6 localhost, which no device alias reaches: session routes bridge them.
    entry.livePeers = routes.peers;
    routes.agent = entry.agent ??= createAgentRegistry({ source: async () => agentPage(await inspectorAgentSource()) });
    // The route reports what the app does through it (its requests, and its console and other hosts through the page script); the inspector, when attached, already sees all of it.
    routes.observe = { onEvents: events => routed(entry, events), script: routeObserveScript };
    entry.remoteProxies = [];
    // One bridge per link, through which the device reaches that provider; switching a link to the published address closes it and back opens it again.
    // `reopen(next)` listens again at the address of a new route (same port and token) when the Mac's network changes.
    entry.openBridge = async ({ repositoryId, remoteUrl }) => {
      const remote = new URL(remoteUrl);
      const open = async (at, token) => {
        const proxy = await shareProxy({ targetPort: Number(remote.port), ttlMs: LIVE_RELOAD_ACCESS_MS, onExpire: () => routeExpired(entry),
          port: routePort(Number(remote.port)), devices: routes.peers, hosts: routes.hosts, observe: routes.observe, agent: routes.agent, ...routes.bindOf(at), ...(token ? { token } : {}) });
        Object.assign(proxy, { repositoryId, remotePath: remote.pathname, reopen: async next => { await proxy.stop().catch(() => {}); return open(next, proxy.token); } });
        const undo = await deviceRoute(entry, target, at, routes.boundPort(proxy)).catch(async error => { await proxy.stop().catch(() => {}); throw error; });
        if (undo) { const stopProxy = proxy.stop; proxy.stop = async () => { await undo(); await stopProxy(); }; }
        return proxy;
      };
      const proxy = await open(routes.choice);
      entry.remoteProxies.push(proxy);
      return routes.endpoint(routes.boundPort(proxy), remote.pathname).url;
    };
    entry.closeBridge = async repositoryId => {
      const closing = entry.remoteProxies.filter(proxy => proxy.repositoryId === repositoryId);
      entry.remoteProxies = entry.remoteProxies.filter(proxy => proxy.repositoryId !== repositoryId);
      for (const proxy of closing) await proxy.stop().catch(() => {});
    };
    for (const link of entry.linked.filter(item => item.source !== 'published')) {
      const bridged = await entry.openBridge(link);
      routes.remoteUrls.push(bridged);
      context.env[link.input.variable] = bridged;
    }
    routes.audience = audience;
    return routes;
  }

  /** How the app's web server starts in this environment; null when there is none. */
  async function hostProfile(intent, context) {
    // Same rule as the planner: the contract's Web entry for this environment; only a project with no contract falls back to its own `npm start`.
    const webSelection = { platform: 'web', stage: intent.stage, variant: intent.variant };
    const profile = runProfileResolver(context.repository, webSelection,
      resolveProjectRun(context.projectContract, { environment: intent.stage, variant: intent.variant, platform: 'web' }).profile,
      await readFile(path.join(context.workspace, 'package.json'), 'utf8').catch(() => null), { contract: Boolean(context.projectContract) });
    return profile?.command ? profile : null;
  }

  /** The dev server of a Live Reload app: its port as soon as it is reserved, and `serving` settles when it answers or fails. */
  async function startHostServer(entry, intent, webProfile, context) {
    await startSourceSync(entry, intent, context);
    entry.hostLaunch = { intent, profile: webProfile, context };
    // The server's port is known once reserved: the route and the build need only that, so they go on while the server compiles.
    let reserved;
    const reservedPort = new Promise((resolve, reject) => { reserved = { resolve, reject }; });
    entry.serverAbort = new AbortController();
    const serving = launchDevServer(entry, intent, webProfile, context, { onReserved: reserved.resolve, background: true, signal: AbortSignal.any([entry.controller.signal, entry.serverAbort.signal]) })
      .then(async launched => {
        requireCondition(launched.port === await reservedPort, 'MFE_START_FAILED');
        entry.process = launched; // A later failure must stop the dev server too.
        return launched;
      });
    entry.serving = serving;
    serving.catch(reserved.reject);
    return { serving, port: await reservedPort };
  }

  /** Whether the dev server can start while the device still turns on: not when the address of a linked project goes into its variables, nor on an iPhone, which may run packaged. */
  const serverBeforeDevice = (entry, intent) => !entry.install && !entry.linked.length && (intent.platform === 'android' || Boolean(intent.device) && !isPhysicalIos(intent.device));

  /** The route through which the installed app loads the dev server, at the address that device can reach. */
  async function startNativeLiveReload(entry, intent, target, context, early) {
    // Without a web server for this environment the app is installed packaged, with no Live Reload (the plan said so).
    const webProfile = await hostProfile(intent, context);
    if (!webProfile) return null;
    const routes = await openRoutes(entry, intent, target, context, await hostFor(entry, intent, target));
    const { physical } = deviceAudience(intent, target, routes.choice);
    const { audience, peers, hosts, agent, observe, bindOf, boundPort, endpoint, remoteUrls } = routes;
    const bind = bindOf(routes.choice);
    const { serving, port: serverPort } = early ?? await startHostServer(entry, intent, webProfile, context);
    // Port and token repeat between sessions because they are compiled into the app, and a new one would force a rebuild.
    const port = routePort(serverPort);
    const addressFor = bound => [audience, routes.choice?.host ?? 'loopback', bound, ...remoteUrls].join('|');
    const known = port ? await buildCache.find(nativeBuildKey({ inputs: (await entry.nativeInputsFor(true)).digest, liveAddress: addressFor(port) })) : null;
    entry.liveProxy = await shareProxy({ targetPort: serverPort, ttlMs: LIVE_RELOAD_ACCESS_MS, onExpire: () => routeExpired(entry), port, devices: peers, hosts, observe, agent, ...bind,
      ...(known?.liveToken ? { token: known.liveToken } : {}) });
    const liveBound = boundPort(entry.liveProxy);
    const undo = await deviceRoute(entry, target, routes.choice, liveBound);
    if (undo) {
      const stopProxy = entry.liveProxy.stop;
      entry.liveProxy.stop = async () => { await undo(); await stopProxy(); };
    }
    if (routes.choice) await watchDeviceReach(entry, routes.choice);
    const address = addressFor(liveBound);
    const { url } = endpoint(liveBound, shareEntryPath(entry.liveProxy.token));
    // The Mac's network changed: the route listens at the new address again (same port and token) and the address the app must point at is returned.
    entry.rebindRoutes = physical ? async next => {
      routes.choice = next;
      const old = entry.liveProxy;
      entry.liveProxy = null;
      await old.stop().catch(() => {});
      peers.clear(); hosts.clear();
      entry.liveProxy = await shareProxy({ targetPort: serverPort, ttlMs: LIVE_RELOAD_ACCESS_MS, onExpire: () => routeExpired(entry), port, devices: peers, hosts, observe, agent, ...bindOf(next), token: old.token });
      await moveBridges(entry, routes, context, next);
      entry.hostChoice = next;
      const bound = boundPort(entry.liveProxy);
      return { serving, url: endpoint(bound, shareEntryPath(entry.liveProxy.token)).url, address: addressFor(bound), token: entry.liveProxy.token };
    } : null;
    return { serving, url, address, token: entry.liveProxy.token };
  }

  async function run(entry, intent, proof) {
    try {
      entry.controller.signal.throwIfAborted();
      const repositories = await catalog(root);
      const registered = repositories.find(item => item.id === intent.repositoryId);
      let repository = registered && forSourceMode(registered, intent.sourceMode ?? 'local');
      const native = intent.platform !== 'web';
      const source = await inspectSource(repository.id, repository.checkoutPath, {
        'source-mode': intent.sourceMode ?? 'local', [`${repository.id}-ref`]: intent.ref, prefer: intent.branchSide,
      });
      const sourceRoot = source.root ?? repository.checkoutPath;
      // Same profile rule as the planner: the project's contract, then the native default or the app's npm start.
      const projectContract = repository ? parseProjectContract(await readContractText(sourceRoot, source, repository.manifest.packageRoot ?? '.')) : null;
      if (repository) repository = { ...repository, manifest: withContractEnvironments(repository.manifest, projectContract) };
      const projectRun = resolveProjectRun(projectContract, { environment: intent.stage, variant: intent.variant, platform: intent.platform });
      const runProfile = repository && runProfileResolver(repository, intent, projectRun.profile,
        native ? null : await readRevisionFile(sourceRoot, proof.commitSha, path.posix.join(repository.manifest.packageRoot ?? '.', 'package.json'), true), { contract: Boolean(projectContract) });
      requireCondition((native || runProfile?.command) &&
        Object.hasOwn(repository?.manifest?.stages ?? {}, intent.stage), 'MANIFEST_INVALID');
      requireCondition(source.sha === proof.commitSha, 'PREFLIGHT_STALE');
      const described = await findCommit(sourceRoot, proof.commitSha);
      const stageName = projectContract?.environments?.[intent.stage]?.name;
      if (stageName) entry.state = { ...entry.state, stageName };
      const appVersion = appVersionOf(await readPackageText(sourceRoot, source, repository?.manifest?.packageRoot ?? '.').catch(() => null));
      entry.state = { ...entry.state, ...(appVersion ? { appVersion } : {}), sourceMode: intent.sourceMode ?? 'local', ...(repository?.checkoutPath ? { sourcePath: repository.checkoutPath } : {}), ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}), commit: { ...(source.branch && source.branch !== 'DETACHED' ? { branch: source.branch } : {}), ...(described ? { author: described.author, message: described.subject } : {}) } };
      entry.controller.signal.throwIfAborted();
      // The linked projects need only the contract: they start now, beside this app's copy, dependencies and variables, and the app waits for them where it uses them.
      const linking = resolveLinks(root, projectContract, intent.links ?? [], intent.repositoryId).then(async providers => { entry.providers = providers; return linkProviders(entry, providers); });
      let linked = false;
      linking.then(() => { linked = true; }, () => {});
      if (native) bootDeviceEarly(entry, intent);
      // A Live Reload app is the folder as it is: its branch and last commit say which code it is.
      const where = intent.sourceMode === 'local' ? [source.branch !== 'DETACHED' && source.branch, described?.subject].filter(Boolean).join(' · ') : '';
      await phase(entry, 'PHASE_STAGE_SOURCE', `Copiando o código ${where ? `de ${where}` : intent.sourceMode === 'ref' && intent.ref ? `da versão ${intent.ref.replace(/^origin\//, '')}` : 'da versão escolhida'} para esta sessão (a sua pasta não muda).`);
      const workspace = await ownedPath(root, `sessions/${entry.id}/workspace`);
      const staged = await stageSource({ root: sourceRoot, sha: proof.commitSha, destination: workspace });
      requireCondition(staged.sha === proof.commitSha && staged.destination === workspace, 'PREFLIGHT_STALE');
      entry.controller.signal.throwIfAborted();
      const packageWorkspace = repository.manifest.packageRoot && repository.manifest.packageRoot !== '.'
        ? await ownedPath(workspace, repository.manifest.packageRoot, { existing: true }) : workspace;
      const nodeManifest = withContractNode(repository.manifest, projectContract), runtimeDir = path.join(root, 'runtimes');
      // The Node the project declares is the Runner's to provide (data folder, no admin): a missing one is installed here, not asked of the person.
      const node = await runtimeResolver(packageWorkspace, nodeManifest, { runtimeDir, env }).catch(async error => {
        const version = error?.code === 'NODE_RUNTIME_MISSING' ? error.details?.version : undefined;
        if (typeof version !== 'string' || !/^\d+(\.\d+){0,2}$/.test(version)) throw error;
        await phase(entry, 'PHASE_NODE_INSTALL', `Instalando o Node ${version} que o projeto usa.`);
        await nodeInstaller(version, { runtimeDir, env, signal: entry.controller.signal });
        return runtimeResolver(packageWorkspace, nodeManifest, { runtimeDir, env });
      });
      const npmrc = await npmrcReader({ env });
      const settings = await getSettings(root);
      const project = projectRegistryConfig(await readRevisionFile(sourceRoot, proof.commitSha, path.posix.join(repository.manifest.packageRoot ?? '.', '.npmrc'), true));
      const registry = registryResolver({ npmrc, env, project, configured: settings.registryUrl });
      const vaultToken = vaultTokenApplies(registry) ? (await resolveCliSecrets('registry/default', ['TOKEN'], { env, root })).TOKEN
        ?? (secretBridge ? await secretBridge.get('registry/default', 'TOKEN') : undefined) : undefined;
      const token = vaultToken ?? npmrc[tokenKeyFor(registry)];
      const install = await installFor(repository, proof.commitSha, projectContract, sourceRoot);
      const localPackages = intent.sourceMode === 'local' ? { from: path.join(sourceRoot, repository.manifest.packageRoot ?? '.') } : undefined;
      const fingerprint = await fingerprintDependencies(packageWorkspace, node.version, registry, install, undefined, localPackages);
      requireCondition(fingerprint.key === proof.dependencyKey, 'PREFLIGHT_STALE');
      entry.controller.signal.throwIfAborted();
      const reused = await dependenciesCached(proof.dependencyKey, root).catch(() => false);
      await phase(entry, 'PHASE_DEPENDENCIES', reused ? `Dependências com Node ${node.version} já estavam guardadas: nada a instalar.`
        : `Preparando dependências com Node ${node.version} (a primeira vez pode levar vários minutos; depois as dependências já estão guardadas).`);
      const dependencies = await installDependencies(packageWorkspace, node, registry, {
        install, localPackages,
        // Native builds write into node_modules (Gradle outputs, plugin hooks): a private APFS clone, never the shared cache.
        mode: native ? 'native' : 'web', root, token, scopes: project.scopes, corporateCaFile: await caFile(root),
        allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation, signal: entry.controller.signal,
      });
      requireCondition(dependencies.key === proof.dependencyKey, 'PREFLIGHT_STALE');
      entry.controller.signal.throwIfAborted();
      await phase(entry, 'PHASE_CONFIG', runProfile ? 'Preparando as variáveis do ambiente para os scripts do projeto.' : 'Aplicando a configuração do ambiente.');
      const materialized = await materializer({ workspace: packageWorkspace, node, manifest: withContractPlatforms(repository.manifest, projectContract), intent,
        root, env, secretBridge, contractLoader: async id => withProjectFields(await contractLoader(id), projectContract, { owns: projectRun.declared }), configurationResolver,
        signal: entry.controller.signal, runProfile, expectedConfigDigest: proof.configDigest, expectedConfigParts: proof.configParts });
      requireCondition(materialized && digest.test(materialized.configDigest) &&
        materialized.configDigest === proof.configDigest && materialized.env &&
        typeof materialized.env === 'object' && !Array.isArray(materialized.env), 'PREFLIGHT_STALE');
      if (materialized.applied?.length) await phase(entry, 'VARIABLES_APPLIED', `${materialized.applied.length} ${materialized.applied.length === 1 ? 'variável do ambiente aplicada' : 'variáveis do ambiente aplicadas'} pelo Runner.\n${materialized.applied.slice(0, 40).join(', ')}`);
      await endPhase(entry);
      // The plan is rechecked from what this start itself read (commit, dependencies, variables): the same proof, with no second trip to git, the network or the devices.
      requireCondition(computeSessionPlanDigest(intent, { ...proof, commitSha: source.sha, dependencyKey: dependencies.key, configDigest: materialized.configDigest }) === entry.state.planDigest, 'PREFLIGHT_STALE');
      entry.controller.signal.throwIfAborted();
      if (!linked && intent.links?.length) {
        const names = (entry.providers ?? []).map(provider => provider.repository.manifest.displayName);
        await phase(entry, 'PHASE_LINKED_WAIT', names.length === 1 ? `Aguardando o projeto ligado ${names[0]} ficar pronto.`
          : `Aguardando os projetos ligados${names.length ? ` ${names.join(', ')}` : ''} ficarem prontos.`);
      }
      await linking;
      entry.controller.signal.throwIfAborted();
      const launchContext = { workspace: packageWorkspace, node, source, repository, projectContract,
        env: { ...materialized.env, ...runnerVariables(intent, entry.id, proof.commitSha) } };
      if (native) return await runNative(entry, intent, { ...launchContext, runProfile });
      // A provider stopped while the app was still preparing is not waited for: the app starts on the published address.
      const gone = entry.linked.filter(link => link.source !== 'published' && ['STOPPING', 'STOPPED', 'FAILED', 'STOP_FAILED'].includes(sessions.get(link.sessionId)?.state.state));
      if (gone.length) {
        entry.linked = entry.linked.map(link => gone.includes(link) ? { ...link, source: 'published', fallbackReason: sessions.get(link.sessionId)?.stoppedByYou ? STOPPED_BY_YOU : 'stopped' } : link);
        await persistExtra(entry, { links: stateLinks(entry.linked) });
        for (const link of gone) await phase(entry, 'LINKED_PROVIDER_FAILED', `${entry.providers?.find(item => item.repository.id === link.repositoryId)?.repository.manifest.displayName ?? 'O projeto ligado'} foi parado antes de o app iniciar. O app segue com o endereço publicado.`, 'warn');
      }
      for (const { remoteUrl, input, source } of entry.linked) if (source !== 'published') launchContext.env[input.variable] = remoteUrl;
      await startSourceSync(entry, intent, launchContext);
      entry.hostLaunch = { intent, profile: runProfile, context: launchContext };
      const launched = await launchDevServer(entry, intent, runProfile, launchContext);
      entry.process = launched;
      entry.controller.signal.throwIfAborted();
      requireCondition(['REMOTE_HTTP_READY', 'HTTP_READY'].includes(launched.readiness) &&
        launched.appReady === 'UNVERIFIED' && typeof launched.stop === 'function' &&
        launched.completed && typeof launched.completed.then === 'function', 'MFE_START_FAILED');
      await setState(entry, 'RUNNING', { port: launched.port, serverUrl: launched.serverUrl,
        ...(launched.remoteUrl ? { remoteUrl: launched.remoteUrl } : {}), readiness: launched.readiness, appReady: 'UNVERIFIED', ...(entry.live ? { live: 'ACTIVE' } : {}) });
      // A remote HTTP artifact cannot authorize the browser APP_READY transition.
      failOnExit(entry, launched);
      return { ...entry.state, stop: () => stop(entry.id) };
    } catch (error) {
      // The failing tool's own error lines, so the log shows what to fix in the project, not only the Runner's sentence.
      if (!entry.stopRequested && !entry.controller.signal.aborted && Array.isArray(error?.details?.output) && error.details.output.length) {
        const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
        await store.append({ channel: 'build', severity: 'error', code: error.code, source: error.details.source, lines: error.details.output, ts: new Date().toISOString() })
          .finally(() => store.close()).catch(() => {});
      }
      // One failure, one error line: the catalog sentence (with the cause) is written when the session fails, so a code without a specific hint adds nothing here.
      if (!entry.stopRequested && !entry.controller.signal.aborted && (failureHints[error?.code] || !errorMessages[error?.code])) {
        entry.failureLogged = error?.code;
        await phase(entry, /^[A-Z][A-Z0-9_]+$/.test(error?.code ?? '') ? error.code : 'SESSION_START_FAILED', failureMessage(error), 'error').catch(() => {});
      }
      entry.serverAbort?.abort();
      await entry.serving?.then(launched => { entry.process ??= launched; }, () => {});
      await settleDeviceBoot(entry);
      if (entry.state.ownsProcesses && !entry.state.processOwner && !entry.process && !entry.spawned) entry.state = { ...entry.state, ownsProcesses: false };
      if (error?.code === 'PROCESS_STOP_FAILED') {
        entry.cleanupUncertain = true;
        await setState(entry, 'FAILED', { reason: 'PROCESS_STOP_FAILED' });
      } else if (entry.stopRequested || entry.controller.signal.aborted) {
        await finalizeStop(entry);
      } else {
        await closeRoutes(entry);
        if (entry.process) {
          try { const result = await entry.process.stop(); requireCondition(result?.status !== 'FAILED', 'PROCESS_STOP_FAILED'); }
          catch {
            entry.cleanupUncertain = true;
            await setState(entry, 'FAILED', { reason: 'PROCESS_STOP_FAILED' });
            throw new RunnerError('PROCESS_STOP_FAILED');
          }
        }
        await removeInstalledApp(entry).catch(() => {});
        await release(entry).catch(() => { entry.cleanupUncertain = true; });
        const cause = typeof error?.details?.cause === 'string' ? error.details.cause : await stepToolCause(entry);
        await setState(entry, 'FAILED', { reason: /^[A-Z][A-Z0-9_]+$/.test(error?.code) ? error.code : 'SESSION_START_FAILED', ...(cause ? { reasonDetail: cause } : {}) });
      }
      throw error;
    }
  }

  /** What the app drew, looked at after it opened: the screen is the proof of a boot that failed (a capture that stays blank). A console error alone says nothing of it, and a device that cannot be captured proves nothing. */
  async function checkScreen(entry, intent, target, screen, signal) {
    let readable = false;
    const captured = await captureRendered(() => devices.screenshot(intent.platform, target.id, screen).then(() => readFile(screen)).then(png => { readable = true; return png; }), signal, renderCheck);
    if (signal.aborted || !['RUNNING', 'APP_READY'].includes(entry.state.state)) return;
    if (captured) await persistExtra(entry, { screenshot: screen });
    else if (readable) await phase(entry, 'APP_SCREEN_NOT_RENDERED', `${errorMessages.APP_SCREEN_NOT_RENDERED}${entry.lastConsoleCause ? ` Último erro do console: ${entry.lastConsoleCause}.` : ''}`, 'warn');
  }

  // Build → artifact (kept after the session) → device install/launch with a pid as proof.
  async function runNative(entry, intent, { runProfile, ...context }) {
    const { workspace, node, env: profileEnv } = context;
    const signal = entry.controller.signal;
    // Live Reload compiles the dev server's address into the app, so the device must be known before the build.
    requireCondition(!entry.linked.length || !entry.install, 'INSTALL_LINKS_UNSUPPORTED');
    const webProfile = entry.deviceBoot && serverBeforeDevice(entry, intent) ? await hostProfile(intent, context) : null;
    const early = webProfile ? await startHostServer(entry, intent, webProfile, context) : undefined;
    let liveTarget = !entry.install ? await takeDevice(entry, intent, signal) : null;
    if (liveTarget) prepareControl(entry.id, intent.platform, liveTarget.id);
    // A phone where the app needs a secure address (an earlier session said so) runs it packaged: its own origin is secure, and the Runner only observes it.
    const packaged = Boolean(liveTarget) && isPhysicalIos(liveTarget.id) && await isPackagedPhone(root, intent.repositoryId, liveTarget.id).catch(() => false);
    if (packaged) await runnerNote(entry, 'info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
    const inputs = {};
    // Equality of the native compile is proven from the native project, not from the code's version, only for Live Reload: a packaged app also carries the web bundle.
    entry.nativeInputsFor = live => inputs[live] ??= nativeInputsDigest({ work: workspace, platform: intent.platform, live, version: entry.state.planDigest,
      steps: runProfile ?? null, env: profileEnv, volatileEnv: ['MR_SESSION_ID', 'CI_BUILD_ID', 'MR_GIT_SHA', 'CI_GIT_COMMIT_SHA', 'MR_GIT_REF', 'CI_GIT_REF'],
      extra: { stage: intent.stage, variant: intent.variant ?? '', flavors: context.repository?.manifest?.platforms?.android?.flavorByStage ?? {}, physical: isPhysicalIos(liveTarget?.id ?? intent.device) },
      toolchain: intent.platform === 'ios' ? xcodeToolchain : () => androidToolchain(workspace, profileEnv) });
    if (liveTarget && !packaged) entry.liveDevice = liveTarget.id;
    const live = liveTarget && !packaged ? await startNativeLiveReload(entry, intent, liveTarget, context, early) : null;
    const observed = !live && !entry.install && (await devices.listTargets(intent.platform).catch(() => [])).length
      ? await startBranchObserver(entry, intent, await takeDevice(entry, intent, signal), runProfile, context) : null;
    // The server keeps starting while the app builds; the build stops if the server cannot start, and the install waits for the server.
    const buildAbort = new AbortController();
    const buildSignal = AbortSignal.any([signal, buildAbort.signal]);
    let serverReady = !live;
    live?.serving.then(launched => { serverReady = true; entry.devServer = launched; failOnExit(entry, launched); }, error => buildAbort.abort(error));
    // Build, install and open the app for the address the device reaches the Mac at; it runs again when that address changes.
    const requireDevServer = () => requireCondition(!entry.devServerExited, 'MFE_PROCESS_EXITED');
    const settle = extra => { requireDevServer(); return entry.state.state === 'RUNNING' ? persistExtra(entry, extra) : setState(entry, 'RUNNING', extra); };
    const buildAndLaunch = async live => {
      const since = Date.now();
      const inputs = await entry.nativeInputsFor(Boolean(live));
      const buildKey = nativeBuildKey({ inputs: inputs.digest, liveAddress: live?.address ?? observed?.address });
      const scope = [intent.repositoryId, intent.platform, intent.stage, intent.variant ?? ''].join('|');
      const liveToken = live?.token ?? observed?.token;
      // Two sessions that want the same binary compile it once: the second waits, then finds it recorded.
      const building = buildCache.exclusive(buildKey, buildSignal, async () => {
        // The server.url compiled into the app carries the session token: a recorded build with another token would open a dead address.
        const reused = await buildCache.find(buildKey, { liveToken });
        if (reused) {
          await phase(entry, 'PHASE_BUILD_REUSED', inputs.byNative ? `App nativo igual ao da sessão anterior: reaproveitado (${path.basename(reused.receipt.file)}).`
            : `Reaproveitando ${path.basename(reused.receipt.file)} (mesma versão do código, variáveis e passos da última vez).`);
          return reused.receipt;
        }
        const changed = inputs.byNative && await buildCache.hasScope(scope);
        await phase(entry, 'PHASE_BUILD', `${changed ? 'O código nativo mudou: gerando' : 'Gerando'} o app ${intent.platform === 'ios' ? 'do iPhone' : 'do Android'}${intent.variant ? ` (${intent.variant})` : ''}. A primeira vez demora mais, porque baixa as dependências.`);
        const built = await nativeBuilder({ sessionRoot: entry.root, sessionId: entry.id, work: workspace, platform: intent.platform, stage: intent.stage,
          flavorByStage: context.repository?.manifest?.platforms?.android?.flavorByStage ?? {},
          profile: runProfile && { ...runProfile, steps: expandedSteps(runProfile, profileEnv) }, nodePath: node.nodePath, npmCliPath: node.npmCliPath, env: profileEnv, signal: buildSignal,
          physicalDevice: isPhysicalIos(liveTarget?.id ?? intent.device), signingTeam: async () => buildSigningTeam((await getSettings(root)).iosSigningTeam ?? undefined), localSource: context.repository?.checkoutPath,
          ...(live || observed ? { beforeCompile: async () => {
            await (live ? pointAppAtDevServer({ work: workspace, platform: intent.platform, url: live.url }) : embedObserver({ work: workspace, platform: intent.platform, url: observed.url }));
            await phase(entry, 'PHASE_APP_OBSERVE', 'Console, rede e inspetor ligados só nesta sessão (o seu projeto não muda).').catch(() => {});
          } } : {}) });
        buildSignal.throwIfAborted();
        // Automatic toolchain repairs are part of the session proof (code, step and action only).
        if (built?.repairs?.length) { entry.state = { ...entry.state, nativeRepairs: built.repairs }; await persist(entry); }
        await phase(entry, 'PHASE_ARTIFACT', 'Guardando o app gerado.');
        const collected = await artifactCollector({ root, sessionId: entry.id, work: workspace, platform: intent.platform, since,
          prefer: intent.platform === 'android' ? '.apk' : '.app', variant: built?.variant,
          provenance: { repositoryId: intent.repositoryId, commitSha: entry.state.commitSha, planDigest: entry.state.planDigest, stage: intent.stage, variant: intent.variant } });
        await buildCache.save(buildKey, collected, liveToken, scope);
        return collected;
      });
      // A build stopped because the server could not start says why the server could not, not that it was stopped.
      const receipt = await building.catch(async error => { if (buildAbort.signal.aborted && !signal.aborted) await live.serving; throw error; });
      if (!serverReady) await phase(entry, 'PHASE_SERVER', 'Aguardando o servidor do app ficar pronto.');
      const server = live && await live.serving;
      const artifact = { file: receipt.file, kind: receipt.kind, sha256: receipt.sha256, bytes: receipt.bytes, appId: receipt.appId, signature: receipt.signature.status };
      entry.state = { ...entry.state, artifact };
      await persist(entry);
      requireDevServer();
      const installable = ['apk', 'app'].includes(receipt.kind) && receipt.appId;
      const targets = installable ? await devices.listTargets(intent.platform).catch(() => []) : [];
      if (entry.install) {
        requireCondition(installable, 'INSTALL_FILE_UNSUPPORTED');
        requireCondition(targets.length, 'INSTALL_NO_DEVICE');
      }
      if (!installable || !targets.length) {
        await setState(entry, 'RUNNING', { readiness: 'ARTIFACT_READY', appReady: 'UNVERIFIED' });
        return { ...entry.state, stop: () => stop(entry.id) };
      }
      await phase(entry, 'PHASE_DEVICE', isPhysicalIos(intent.device) ? 'Conectando ao iPhone.'
        : intent.platform === 'ios' ? 'Preparando o simulador (liga o aparelho virtual se estiver desligado).'
          : 'Preparando o aparelho Android (liga o emulador se estiver desligado).');
      const target = liveTarget ?? await takeDevice(entry, intent, signal);
      if (!entry.install) prepareControl(entry.id, intent.platform, target.id);
      if (entry.install) assertInstallable(await packageReader(receipt.file), await devices.deviceFacts(intent.platform, target.id));
      const onLocked = once(() => phase(entry, 'DEVICE_LOCKED', `${target.name} está bloqueado. Desbloqueie a tela: o app abre assim que desbloquear.`, 'warn'));
      if (entry.install) {
        await phase(entry, 'PHASE_INSTALL', `Instalando ${receipt.appId} em ${target.name}.`);
        await noteInstall(entry, intent, target, receipt, await devices.installApp(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked)));
        await phase(entry, 'PHASE_VALIDATE', `Abrindo ${receipt.appId} para conferir.`);
        let crash;
        const warning = await devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked }).then(() => undefined, error => { crash = error?.details?.cause; return signal.aborted ? 'INSTALL_OPEN_CANCELLED' : openWarning(error?.code); });
        await endPhase(entry);
        if (warning === 'INSTALL_OPENED_AND_CLOSED') await phase(entry, warning, crash ? `O app abriu e fechou logo em seguida. Causa: ${crash}` : 'O app abriu e fechou logo em seguida, e o aparelho não registrou a causa.', 'warn');
        const os = await devices.osVersion?.(intent.platform, target.id);
        await settle({ installed: { at: new Date().toISOString(), appId: receipt.appId, sha256: receipt.sha256, device: { id: target.id, name: target.name, ...(os ? { os } : {}) }, ...(warning ? { warning } : {}) } });
        return { ...entry.state, stop: () => stop(entry.id) };
      }
      // The same build the Runner put there, still the last install the device knows (its own record of the install matches), and still there: nothing to send, only open it.
      // A device that keeps no such record (the Simulator, an iPhone) cannot prove nobody installed another build since, so it installs again.
      const stamp = receipt.sha256 ? await devices.installStamp?.(intent.platform, target.id, receipt.appId) : undefined;
      const onDevice = Boolean(stamp) && await installedBuild(root, target.id, receipt.appId, intent.androidUser) === receipt.sha256
        && await installedStamp(root, target.id, receipt.appId, intent.androidUser) === stamp
        && await devices.appInstalled?.(intent.platform, target.id, receipt.appId, { androidUser: intent.androidUser }) === true;
      let launched;
      if (onDevice) {
        await phase(entry, 'PHASE_INSTALL', `${receipt.appId} já está em ${target.name} com este mesmo app: só abrindo.`);
        launched = await devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked });
      } else {
        await phase(entry, 'PHASE_INSTALL', `Instalando e abrindo ${receipt.appId} em ${target.name}.`);
        launched = await devices.installAndLaunch(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked));
        await noteInstall(entry, intent, target, receipt, launched);
        // Only the Install screen leaves an app that works without the Runner: a Branch or Develop app goes when its session stops.
        if (!entry.install) entry.installedForSession = { platform: intent.platform, device: target.id, name: target.name, appId: receipt.appId, user: intent.androidUser };
      }
      await endPhase(entry);
      entry.armReachWarning?.();
      // Live Reload: after the server restarts, the app closes and opens again to load it (nothing is installed again).
      if (live) entry.reloadApp = async () => {
        await devices.terminateApp(intent.platform, target.id, receipt.appId);
        await devices.launchApp(intent.platform, target.id, receipt.appId, { signal: entry.controller.signal, androidUser: intent.androidUser, onLocked });
      };
      await entry.appObserver?.stop().catch(() => {});
      // The app's console and network go to the session logs for as long as it runs, on every platform (one collector, three transports).
      // A name denied before is routed from the page's first moment, so the app loads it at once.
      void routeKnown(entry, intent.platform, target.id).catch(() => {});
      entry.appObserver = observeApp({ platform: intent.platform, device: target.id, appId: receipt.appId, signal: entry.controller.signal,
        onPage: attached => { notePage(entry, attached, () => devices.stillRunning(intent.platform, target.id, receipt.appId)); for (const watcher of entry.pageWatchers ?? []) watcher(attached); },
        record: events => { void recordObserved(entry.id, events).catch(() => {}); },
        log: message => {
          if (entry.state.appInspector) entry.state = { ...entry.state, appInspector: undefined };
          void phase(entry, 'PHASE_APP_OBSERVE', message).catch(() => {});
        },
        onUnavailable: async reason => {
          const say = (code, message, severity) => phase(entry, code, message, severity).catch(() => {});
          // With Live Reload the route already records the app's console and network: the inspector only adds detail, and nothing is asked of the device.
          const viaRoute = Boolean(entry.liveProxy);
          if (reason === 'no-page') await say('APP_INSPECTOR_WAITING', viaRoute && entry.liveProxy.requests() === 0
            ? 'O app abriu no iPhone, mas a tela dele ainda não carregou: o iPhone ainda não alcançou o Mac. O Runner continua tentando e registra o console e a rede assim que carregar.'
            : 'O app abriu no iPhone, mas a tela dele ainda não carregou. O Runner continua tentando e registra o console e a rede assim que carregar.', 'info');
          else if (viaRoute) return;
          else if (reason === 'not-debuggable') await say('APP_WEBVIEW_NOT_DEBUGGABLE', 'O app está aberto, mas a tela dele não aceita depuração: o console e a rede dele não são registrados.', 'warn');
          else if (reason === 'no-app' && (await devices.stillRunning(intent.platform, target.id, receipt.appId).catch(() => false))) {
            entry.state = { ...entry.state, appInspector: 'NOT_LISTED' };
            await say('APP_INSPECTOR_NOT_LISTED', 'O iPhone não listou este app para leitura do console e da rede. Se o Inspetor Web estiver desligado, ligue em Ajustes → Apps → Safari → Avançado; o registro começa sozinho assim que o app aparecer.', 'warn');
          } else if (reason === 'cable') await say('APP_INSPECTOR_NEEDS_CABLE', 'O console e a rede deste app chegam pelo Runner. Para ver Elementos e Fontes do inspetor, conecte o iPhone ao Mac com cabo USB: eles aparecem sozinhos assim que conectar.', 'warn');
          else if (reason === 'no-app') await say('APP_INSPECTOR_WAITING', 'O app não está aberto no iPhone: o console e a rede dele são registrados assim que abrir.', 'info');
          else await say('APP_INSPECTOR_UNREACHABLE', 'Não foi possível abrir a conexão do Mac com o Inspetor Web do iPhone. O Runner continua tentando: confira se o iPhone está desbloqueado e conectado ao Mac.', 'warn');
        } });
      // A Live Reload app loads from this Mac and dies with the session; a Branch app is self-contained and stays open on the device.
      entry.process = { stop: async () => { if (live) await devices.terminateApp(intent.platform, target.id, receipt.appId); return entry.devServer?.stop() ?? { status: 'STOPPED' }; } };
      const screen = await ownedPath(root, `artifacts/${entry.id}/screen.png`);
      // No screenshot exists on a physical device: the WebView reaching the dev server through the session's route is the proof.
      if (entry.liveProxy && !entry.liveProxy.requests()) {
        await phase(entry, 'PHASE_FIRST_REQUEST', 'Aguardando o app abrir a primeira tela (até 1 minuto).');
        for (const end = Date.now() + firstScreenMs; !entry.liveProxy.requests() && Date.now() < end;) await delay(FIRST_SCREEN_POLL_MS, undefined, { signal });
        await endPhase(entry);
        // Never silent: the app did not ask for its first screen, and the last thing it said is the likeliest reason.
        if (!entry.liveProxy.requests()) {
          await persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.noFirstScreen });
          watchLateFirstScreen(entry, Date.now());
        }
        if (!entry.liveProxy.requests()) await phase(entry, 'APP_FIRST_SCREEN_TIMEOUT', `O app não abriu a primeira tela em 1 minuto.${entry.lastConsoleError ? ` Último erro do console: ${entry.lastConsoleError}` : ' O console do app não registrou erro.'}`, 'warn');
      }
      if ((await devices.stillRunning(intent.platform, target.id, receipt.appId)) === false) throw new RunnerError('APP_CRASHED', { cause: await devices.crashCause?.(intent.platform, target.id, receipt.appId) });
      const os = await devices.osVersion?.(intent.platform, target.id);
      await settle({ readiness: 'APP_LAUNCHED', appReady: 'UNVERIFIED', appStatus: 'OPEN',
        device: { id: target.id, name: target.name, ...(os ? { os } : {}), ...(launched.profile ? { profile: launched.profile } : {}) }, pid: launched.pid,
        ...(live ? { live: 'ACTIVE', serverUrl: server.serverUrl, port: server.port, ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}),
          ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) } : {}) });
      // The app is open now; whether its screen rendered is checked afterwards and reported when it did not. A capture that fails never fails the session.
      entry.screenCheck = checkScreen(entry, intent, target, screen, signal).catch(() => {});
      // Closing the app or unplugging the device is the person's: the session says so with what the device reports and closes nothing.
      entry.appMonitor?.stop();
      if (devices.appStatus) entry.appMonitor = monitorApp({ probe: () => devices.appStatus(intent.platform, target.id, receipt.appId),
        active: () => ['RUNNING', 'APP_READY'].includes(entry.state.state) && !entry.stopRequested, intervalMs: appMonitorMs, onChange: status => reportAppStatus(entry, status) });
      return { ...entry.state, stop: () => stop(entry.id) };
    };
    const started = await buildAndLaunch(live);
    // An emulator restarts from the same virtual device with a window, without one, or after the person closed its window; the app opens again each time.
    if (entry.state.device?.id?.startsWith('emulator-')) entry.avd = await Promise.resolve(devices.deviceIdentity?.(intent.platform, entry.state.device.id)).catch(() => undefined);
    // Every way of bringing the device back ends the same way as a device that answers again: the routes go to the device it is now, the control starts over and the window is told.
    const deviceReturned = async () => {
      for (const port of entry.reversed?.keys() ?? []) entry.reversed.set(port, entry.state.device.id);
      await deviceBack(entry);
    };
    entry.restartEmulator = async mode => {
      const say = DEVICE_RESTARTS[mode];
      entry.recovering = true;
      try {
        await phase(entry, 'DEVICE_REOPEN', say.start);
        entry.appMonitor?.stop();
        await closeControl(entry);
        const options = { signal, dnsServers: await emulatorDns(intent) };
        const restarted = intent.platform === 'ios' ? await devices.ensureTarget('ios', entry.state.device.id, options)
          : mode === 'window' ? await devices.reopenEmulatorWithWindow(entry.state.device.id, options) : await devices.restartEmulator(entry.state.device.id, { ...options, avd: entry.avd, window: false });
        if (liveTarget) liveTarget = restarted;
        await buildAndLaunch(live);
        await deviceReturned();
        await phase(entry, 'DEVICE_REOPEN', say.done);
      } finally { entry.recovering = false; }
    };
    // Starts the app from nothing on the device: the build of the session goes on again clean (what the device had is removed first) and opens, which is the same on Android, the Simulator and an iPhone.
    // The app leaves and comes back on purpose, so the monitor that reports a closed app waits until it is open again.
    entry.startOver = async () => {
      entry.recovering = true;
      try {
        entry.appMonitor?.stop();
        await forgetInstalledBuild(root, entry.state.device.id, entry.state.artifact.appId, intent.androidUser);
        await phase(entry, 'APP_START_OVER', 'Começando do zero: o app sai do aparelho e o desta sessão é instalado de novo.');
        entry.keptOnDevice = undefined;
        await buildAndLaunch(live);
        await deviceReturned();
        const kept = entry.keptOnDevice;
        await phase(entry, 'APP_START_OVER', kept ? 'O app foi instalado por cima e abriu: você não permitiu apagar o que já estava no aparelho, e os dados dele ficaram.' : 'O app foi instalado de novo e abriu.');
        return { kept: kept ?? false };
      } finally { entry.recovering = false; }
    };
    if ((live || observed) && entry.rebindRoutes) entry.stopHostWatch = watchDeviceHost({ choose: deviceHost, current: entry.hostChoice, pollMs: networkPollMs, recheckMs: networkRecheckMs,
      isBusy: () => entry.recovering || !['RUNNING', 'APP_READY'].includes(entry.state.state),
      onLost: () => entry.noteReach('info', 'DEVICE_HOST_LOST', errorMessages.DEVICE_HOST_LOST),
      onChange: async (next, { wasLost }) => {
        if (entry.stopRequested) return;
        entry.recovering = true;
        try {
          await phase(entry, 'NETWORK_CHANGED', 'A rede do computador mudou; ajustando o app para o novo endereço.');
          const moved = hostKey(next) !== hostKey(entry.hostChoice);
          const fresh = await entry.rebindRoutes(next);
          // The linked projects' addresses are served by this app's server: it starts again with the bridges' new address (same port).
          if (live && entry.remoteProxies?.length) {
            await phase(entry, 'NETWORK_CHANGED', 'Reiniciando o servidor do app com o novo endereço dos projetos ligados.');
            const launched = await restartDevServer(entry, async () => {});
            fresh.serving = Promise.resolve(launched);
          }
          if (!live) Object.assign(observed, fresh);
          if (moved || wasLost) await buildAndLaunch(live && { ...live, ...fresh });
          await phase(entry, 'NETWORK_CHANGED', 'O app já usa o novo endereço do computador.');
        } catch (error) {
          await entry.noteReach('warn', 'DEVICE_HOST_RECOVERY_FAILED', `O Runner não conseguiu ajustar o app ao novo endereço do computador: ${failureMessage(error)}`);
        } finally { entry.recovering = false; }
      } });
    return started;
  }

  async function start(input, { planDigest, id = randomUUID(), signal, install = false, onPhase } = {}) {
    checkRoot();
    if (env === process.env) await detectSystemProxy();
    requireCondition(input && typeof input === 'object' && !Array.isArray(input) &&
      typeof input.repositoryId === 'string' && isStageName(input.stage) &&
      ['web', 'android', 'ios'].includes(input.platform) && sessionName.test(id) && digest.test(planDigest) &&
      Object.keys(input).every(key =>
        ['repositoryId', 'stage', 'platform', 'variant', 'sourceMode', 'ref', 'branchSide', 'device', 'androidUser', 'links'].includes(key)), 'COMMAND_INVALID');
    requireCondition(input.links === undefined || (Array.isArray(input.links) && input.links.length <= 16 && input.links.every(link => typeof link?.repositoryId === 'string' && ['local', 'ref'].includes(link.sourceMode) && (link.sourceMode === 'ref' ? typeof link.ref === 'string' && link.ref !== '' : link.ref === undefined))), 'COMMAND_INVALID');
    // Snapshot prevents a caller mutating the RunIntent during asynchronous work.
    const intent = JSON.parse(JSON.stringify(input));
    signal?.throwIfAborted();
    const first = await planner(intent, { root, env, secretBridge, install, reuseShown: true });
    signal?.throwIfAborted();
    const proof = validatePlan(first, intent, planDigest);
    requireCondition(!sessions.has(id), 'RUNNER_BUSY');
    await mkdir(await ownedPath(root, 'sessions'), { recursive: true, mode: 0o700 });
    const sessionRoot = await ownedPath(root, `sessions/${id}`);
    try { await mkdir(sessionRoot, { mode: 0o700 }); }
    catch (error) { if (error.code === 'EEXIST') throw new RunnerError('RUNNER_BUSY'); throw error; }
    await mkdir(path.join(sessionRoot, 'receipts'), { mode: 0o700 });
    const entry = { id, root: sessionRoot, controller: new AbortController(), writes: Promise.resolve(),
      reservation: null, process: null, stopRequested: false, closing: null, install, onPhase,
      state: { schemaVersion: 3, owner: OWNER, id, repositoryId: intent.repositoryId, ...(install ? { install: true } : {}), ownsProcesses: false,
        stage: intent.stage, platform: intent.platform, variant: intent.variant,
        // Known from the first state, so a start that fails early still says which way it was started.
        sourceMode: intent.sourceMode ?? 'local', ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}),
        // What "Rodar de novo" repeats; the intent holds choices only, never config values.
        intent: Object.fromEntries(['repositoryId', 'stage', 'platform', 'variant', 'sourceMode', 'ref', 'branchSide', 'device', 'androidUser', 'links']
          .filter(key => intent[key] !== undefined).map(key => [key, intent[key]])),
        createdAt: new Date().toISOString(), commitSha: proof.commitSha,
        planDigest, state: 'READY', readiness: 'UNVERIFIED', appReady: 'UNVERIFIED',
        updatedAt: new Date().toISOString() } };
    sessions.set(id, entry);
    const abort = () => { entry.stopRequested = true; entry.stoppedByYou ||= signal?.reason?.message === STOPPED_BY_YOU; entry.controller.abort(); };
    signal?.addEventListener('abort', abort, { once: true });
    entry.detach = () => signal?.removeEventListener('abort', abort);
    try {
      await persist(entry);
      await setState(entry, 'STARTING');
      entry.control = await startControl(entry, () => stop(id).catch(() => {}));
      if (signal?.aborted) abort();
      entry.startPromise = run(entry, intent, proof).finally(async () => {
        if (['STOPPED', 'FAILED'].includes(entry.state.state)) await closeControl(entry);
      });
      return await entry.startPromise;
    } catch (error) {
      if (!entry.startPromise) {
        // The original error is what the user must see: cleanup failures and an invalid READY->FAILED must not replace it.
        try {
          await closeControl(entry);
          if (entry.state.state === 'STARTING') await setState(entry, 'FAILED', { reason: 'SESSION_START_FAILED' });
        } catch { /* Best effort; the session is released below either way. */ }
        finally { sessions.delete(id); entry.detach(); }
      }
      throw error;
    }
  }

  async function stop(id, { restarting = false, byYou = false } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!restarting) entry.stopAsked = true;
    if (byYou) entry.stoppedByYou = true;
    if (!restarting && !entry.stopRequested && !entry.install && !['STOPPING', 'STOPPED', 'FAILED'].includes(entry.state.state)) await phase(entry, 'SESSION_STOPPED_BY_USER', 'Sessão parada por você.').catch(() => {});
    entry.stopRequested = true;
    entry.controller.abort();
    if (entry.startPromise) await entry.startPromise.catch(() => {});
    if (entry.switching) await entry.switching.promise.catch(() => {});
    if (entry.exitCleanup) {
      await entry.exitCleanup;
      if (entry.state.state === 'FAILED' && !entry.cleanupUncertain) return entry.state;
    }
    return finalizeStop(entry);
  }

  /** Reads the real processes of a session left uncertain; when they are gone it finishes the stop. Nothing is killed here. */
  async function verify(id) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!isUncertain(entry.state) || !await processesGone(entry.state)) return entry.state;
    entry.cleanupUncertain = true;
    return finalizeStop(entry);
  }

  /**
   * Builds the Branch and installs it on the device, with no observer, route or session left: the same build and install as a session, then the workspace goes away
   * and the app stays on the device, complete and independent of the Runner.
   */
  async function installBranch(input, options) {
    requireCondition(input?.sourceMode === 'ref' && input.platform !== 'web', 'INSTALL_BRANCH_REQUIRED');
    const started = await start(input, { ...options, install: true });
    // The app is already on the device: a failed cleanup is a warning about what is left behind, not a failed install.
    const stopped = await stop(started.id).catch(() => null);
    const installed = started.installed && !stopped ? { ...started.installed, cleanupFailed: true } : started.installed;
    return { id: started.id, installed, commitSha: started.commitSha, ...(started.appVersion ? { appVersion: started.appVersion } : {}), state: stopped?.state ?? 'STOP_FAILED' };
  }

  // App shutdown: stop every live session so no detached dev server outlives the core.
  async function stopAll() {
    const live = [...sessions.values()].filter(entry => !['STOPPED', 'FAILED'].includes(entry.state.state));
    const stopped = await Promise.allSettled(live.map(entry => stop(entry.id)));
    const resolver = await dnsFallback; dnsFallback = null; await resolver?.stop().catch(() => {});
    return stopped;
  }

  // The browser probe runs in Electron main; only a Host dev server (HTTP_READY) can become APP_READY.
  async function markAppReady(id, { ready, errors = [], warnings = [] } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (entry.state.state !== 'RUNNING' || entry.state.readiness !== 'HTTP_READY') return { ...entry.state };
    if (ready === true) await setState(entry, 'APP_READY', { appReady: 'VERIFIED', appWarnings: warnings.slice(0, 20).map(String) });
    else {
      entry.state = { ...entry.state, appReady: 'FAILED', appReadyErrors: errors.slice(0, 5).map(String), updatedAt: new Date().toISOString() };
      await persist(entry);
    }
    return { ...entry.state };
  }

  // What the app printed and requested while the person used it in the Runner's browser window, kept in the session logs.
  /** An app stuck on its splash says why in its console: a native plugin that the installed app does not have, or a failed bootstrap. Each is explained once, as a warning of the session, with the action. */
  async function explainBootFailure(entry, log) {
    if (log.severity === 'error' || log.severity === 'fatal') { entry.lastConsoleError = String(log.message).slice(0, 240); entry.lastConsoleCause = consoleCause(log); }
    const warning = bootWarning(log, (entry.bootWarned ??= new Set()), (() => { try { return new URL(entry.pageUrl).origin; } catch { return ''; } })());
    if (warning) await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: warning.code, message: warning.message, ts: new Date().toISOString() });
    if (entry.pageSecure === false && webCryptoFailure(log)) void runPackaged(entry);
  }

  // The Runner's address on a physical iPhone is plain HTTP, which is no secure context: an app that needs WebCrypto fails there. The session is made again with the app packaged (its own secure origin), and so is every later one on this phone.
  async function runPackaged(entry) {
    if (!entry.liveDevice || !entry.liveProxy || entry.packagedSwitch || entry.stopRequested || entry.install) return;
    entry.packagedSwitch = true;
    const note = (severity, code, message) => runnerNote(entry, severity, code, message);
    try {
      await rememberPackagedPhone(root, entry.state.repositoryId, entry.liveDevice);
      if (entry.stopRequested) return;
      await note('info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
      await stop(entry.id, { restarting: true });
      if (entry.stopAsked) return;
      await launchLinked(entry.state.intent);
    } catch (error) { await note('warn', 'APP_PACKAGED_RESTART_FAILED', `${errorMessages.APP_PACKAGED_RESTART_FAILED} ${failureMessage(error)}`); }
  }

  /** What the page script reports through the route: all of it while no inspector is attached, and only the requests the inspector did not see once one is (what a native bridge sends never crosses the WebView's network). */
  function routed(entry, events) {
    // Where the page is and what the person did in it never reach the inspector: they always count.
    const locations = events.filter(event => event?.kind === 'location' || event?.kind === 'step');
    if (locations.length) void recordObserved(entry.id, locations, { viaRoute: true }).catch(() => {});
    const rest = events.filter(event => !locations.includes(event));
    if (!rest.length) return;
    if (!entry.appObserver?.page?.()) { void recordObserved(entry.id, rest).catch(() => {}); return; }
    entry.routeHttp ??= createRouteHttp({ ...routeHttpOptions });
    void entry.routeHttp.unseen(rest).then(fresh => fresh.length ? recordObserved(entry.id, fresh, { viaRoute: true }) : undefined).catch(() => {});
  }

  async function recordObserved(id, events = [], { viaRoute = false } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!viaRoute && entry.appObserver?.page?.()) (entry.routeHttp ??= createRouteHttp({ ...routeHttpOptions })).inspector(events);
    if (['STOPPED', 'FAILED'].includes(entry.state.state)) { await entry.swGroup?.flush(); await entry.observeStore?.close().catch(() => {}); entry.observeStore = undefined; return; }
    entry.observeStore ??= sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    const unresolved = new Map();
    for (const raw of events.slice(0, 500)) {
      // What the person did is for the video being recorded, never a log line.
      if (raw?.kind === 'step') { onStep(id, raw); continue; }
      // A request the session's route carried is logged with the address the app asked for.
      const event = entry.routedUrl && typeof raw.url === 'string' ? { ...raw, url: entry.routedUrl(raw.url) } : raw;
      // Where the app's page is now: kept for the address bar, which hears about it instead of asking.
      if ((event.kind === 'location' || event.kind === 'navigation') && typeof event.url === 'string' && /^https?:/i.test(event.url)) { entry.pageUrl = event.url; onLocation(id, event.url); }
      if (event.kind === 'location' && typeof event.secure === 'boolean') entry.pageSecure = event.secure;
      const reloads = event.kind === 'navigation' ? (entry.reloadWatch ??= createReloadWatch()).load(Date.now(), event.url) : null;
      if (reloads) {
        const found = reloadLoopCause({ urls: entry.reloadWatch.recent(), lastError: entry.lastConsoleError });
        await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'PAGE_RELOAD_LOOP', message: errorMessages.PAGE_RELOAD_LOOP.replace('{count}', String(reloads)).replace('{cause}', found.text),
          detail: { cause: found.cause, addresses: entry.reloadWatch.recent().slice(-10), lastError: entry.lastConsoleError }, id: newEventId(), ts: new Date().toISOString() }).catch(() => {});
      }
      // A native HTTP call the app refused on trust never reaches Rede: the device log is the only place that says why, once per session.
      if (event.kind === 'native' && !entry.trustWarned && NATIVE_TRUST_REFUSED.test(String(event.text ?? ''))) {
        entry.trustWarned = true;
        await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'NATIVE_TRUST_REFUSED', message: errorMessages.NATIVE_TRUST_REFUSED, id: newEventId(), ts: new Date().toISOString() }).catch(() => {});
      }
      if (event.kind === 'navigation') entry.consoleGroups?.reset();
      const seen = observedLog(event);
      const log = event.kind === 'console' ? (entry.consoleGroups ??= createConsoleGroups()).take(seen ?? { message: '' }, event) : seen;
      if (!log || !seen) continue;
      const logId = newEventId();
      if (log.channel === 'http') await saveRequest(entry.root, logId, requestRecord(event), { requestBody: bodyBuffer(event.requestBody), responseBody: bodyBuffer(event.responseBody) }).catch(() => {});
      const stamped = { ...log, id: logId, ts: log.ts ?? new Date(happenedAt(event)).toISOString() };
      if ((entry.swGroup ??= createServiceWorkerGroup(item => entry.observeStore?.append(item))).take(stamped)) continue;
      await entry.observeStore.append(stamped).catch(() => {});
      if (log.channel === 'console') await explainBootFailure(entry, log).catch(() => entry.observeStore?.append({ channel: 'runner', severity: 'warn', code: 'BOOT_EXPLANATION_FAILED', message: 'O Runner não conseguiu analisar o erro do app ao iniciar; o erro continua nos logs do app.', ts: new Date().toISOString() }).catch(() => {}));
      const hostname = event.kind === 'http' && event.failed === true ? (() => { try { return new URL(event.url).hostname; } catch { return ''; } })() : '';
      if (hostname && !(entry.dnsWarned ??= new Set()).has(hostname) && (entry.dnsTries ??= new Map()).get(hostname) !== 2 && unresolved.size < 8) unresolved.set(hostname, event);
    }
    // A name the DNS did not know and the public internet does: one warning per host, checked side by side and only a couple of times.
    await Promise.all([...unresolved].map(async ([hostname, event]) => {
      entry.dnsTries.set(hostname, (entry.dnsTries.get(hostname) ?? 0) + 1);
      const warning = await dnsFailureWarning(event).catch(() => null);
      if (!warning) return;
      entry.dnsWarned.add(hostname);
      if (await routeUnresolved(entry, hostname).catch(() => false)) return;
      await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'APP_HOST_UNRESOLVED', message: warning.message, ts: new Date().toISOString() }).catch(() => {});
    }));
  }

  /**
   * Opens the session's virtual device outside the Runner. A Simulator opens as it is; an emulator restarts with a window (the app is installed again), so that only happens when `restart` says the person agreed.
   */
  async function openDeviceOutside(id, { restart = false } = {}) {
    const entry = sessions.get(id);
    const device = entry?.state?.device;
    requireCondition(device?.id && ['RUNNING', 'APP_READY'].includes(entry.state.state), 'SESSION_NOT_LIVE');
    if (entry.state.platform === 'ios') {
      requireCondition(!isPhysicalIos(device.id), 'DEVICE_OPEN_UNSUPPORTED');
      await devices.openSimulatorWindow(device.id);
      return { opened: true };
    }
    requireCondition(device.id.startsWith('emulator-') && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    // An emulator that already has a window (the person's own, or this one after a restart) has nothing to open.
    if (await devices.emulatorHasWindow(device.id)) return { opened: true, alreadyOpen: true };
    requireCondition(restart, 'DEVICE_RESTART_REQUIRED');
    await restartingEmulator(entry, 'window');
    return { opened: true, restarted: true };
  }

  // Restarting the device and starting the app over both end in one install and launch, so only one runs at a time: a second request of the same kind joins the one in progress, another kind waits its turn.
  function exclusive(entry, kind, work) {
    const running = entry.deviceWork;
    if (running?.kind === kind) return running.done;
    const done = (running ? running.done.catch(() => {}) : Promise.resolve()).then(work).finally(() => { if (entry.deviceWork?.done === done) entry.deviceWork = null; });
    entry.deviceWork = { kind, done };
    return done;
  }

  const restartingEmulator = (entry, mode) => exclusive(entry, 'restart', () => entry.restartEmulator(mode));

  function liveDevice(id) {
    const entry = sessions.get(id);
    const device = entry?.state?.device;
    requireCondition(device?.id && ['RUNNING', 'APP_READY'].includes(entry.state.state), 'SESSION_NOT_LIVE');
    return { entry, device };
  }

  /**
   * Takes the session's virtual device back inside the Runner. The Simulator app quits and the device keeps running; an emulator restarts without a window (the app opens again), so that
   * only happens when `restart` says the person agreed. The session, its screen and its logs go on.
   */
  async function closeDeviceOutside(id, { restart = false } = {}) {
    const { entry, device } = liveDevice(id);
    if (entry.state.platform === 'ios') {
      requireCondition(!isPhysicalIos(device.id), 'DEVICE_OPEN_UNSUPPORTED');
      await devices.closeSimulatorWindow();
      return { closed: true };
    }
    requireCondition(device.id.startsWith('emulator-') && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    if (!(await devices.emulatorHasWindow(device.id))) return { closed: true, alreadyClosed: true };
    requireCondition(restart, 'DEVICE_CLOSE_RESTART_REQUIRED');
    await restartingEmulator(entry, 'headless');
    return { closed: true, restarted: true };
  }

  /** Starts the session's app from nothing on its device (Android, Simulator and iPhone alike): the app and its data go, the session's build is installed again and opens. */
  async function startOver(id) {
    const { entry } = liveDevice(id);
    requireCondition(entry.startOver && entry.state.artifact?.appId, 'OPERATION_UNSUPPORTED');
    const { kept } = await exclusive(entry, 'start-over', () => entry.startOver());
    return { started: true, ...(kept ? { kept } : {}) };
  }

  /** Turns the session's virtual device on again after it was lost (an emulator closed with the X, a Simulator shut down): it boots for the session and the app opens again. */
  async function restartDeviceOfSession(id) {
    const { entry, device } = liveDevice(id);
    const simulator = entry.state.platform === 'ios' && !isPhysicalIos(device.id);
    requireCondition((simulator || device.id.startsWith('emulator-')) && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    // A device the Runner could not ask counts as still on: it never turns on again over a device that may be running.
    const on = simulator ? (await devices.simulatorBooted(device.id)) !== false : await devices.emulatorAttached(device.id);
    if (on) return { restarted: false, running: true };
    await restartingEmulator(entry, 'revive');
    return { restarted: true };
  }

  /** Whether the session's device is shown outside the Runner now, and what the window can do about it: `closeOutside` (Simulator app open, or an emulator with a window), `openOutside`, `restart` (the emulator ended). A physical device has none. */
  async function deviceWindow(id) {
    const { entry, device } = liveDevice(id);
    if (entry.state.platform === 'ios') {
      if (isPhysicalIos(device.id)) return { outside: false, closeOutside: false, openOutside: false, restart: false };
      const booted = (await devices.simulatorBooted(device.id)) !== false;
      const outside = booted && await devices.simulatorWindowOpen();
      return { outside, closeOutside: outside, openOutside: booted && !outside, restart: !booted };
    }
    if (!device.id.startsWith('emulator-') || !entry.restartEmulator) return { outside: false, closeOutside: false, openOutside: false, restart: false };
    const running = await devices.emulatorAttached(device.id);
    const outside = running && await devices.emulatorHasWindow(device.id);
    return { outside, closeOutside: outside, openOutside: running && !outside, restart: !running };
  }

  return { start, installBranch, stop, verify, stopAll, relink, openDeviceOutside, closeDeviceOutside, restartDevice: restartDeviceOfSession, deviceWindow, startOver, markAppReady, recordObserved, /** Boots a device the way a session does (an emulator gets the same DNS), for the agent and the screen alike. */ bootDevice: async (platform, device) => devices.ensureTarget(platform, device, { dnsServers: await emulatorDns({ platform }) }), /** The page connection the app's WebView shares with the recorder, when attached. */ agentOf: id => sessions.get(id)?.agent, peersOf: id => [...(sessions.get(id)?.livePeers ?? [])], pageOf: id => sessions.get(id)?.appObserver?.page?.(), /** The last address the app's page reported. */ pageUrl: id => sessions.get(id)?.pageUrl,
    /** Hears the app's WebView page attach and drop (it restarts); returns the way to stop listening. */
    watchPage(id, watcher) { const entry = sessions.get(id); if (!entry) return () => {}; (entry.pageWatchers ??= new Set()).add(watcher); return () => entry.pageWatchers.delete(watcher); },
    /** Every session this Runner holds, as last saved. */
    states: () => [...sessions.values()].flatMap(entry => entry.state ? [entry.state] : []),
    get(id) {
      const entry = sessions.get(id);
      return entry?.state && { ...entry.state, ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}), ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) };
    } };
}
