import { createHash } from 'node:crypto';
import { freeBytesOf } from '../../../shared/files/disk-free.mjs';
import { readFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';
import { portFree } from '../../../shared/process/ports.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir } from '../../../shared/files/paths.mjs';
import { findRepository, forSourceMode, listRepositories, resolveRunProfile } from '../../projects/application/catalog.mjs';
import { errorMessages } from '../../../shared/domain/error-messages.mjs';
import { PROJECT_CONTRACT_FILE, contractProblemText, parseProjectContract, projectInstallCommand, requirements, withContractNode, withContractEnvironments, withContractPlatforms, withProjectFields } from '../../projects/application/project-contract.mjs';
import { availability, configuredCells, resolveProjectRun } from '../../projects/domain/project-run.mjs';
import { readProjectFile } from '../../projects/infrastructure/project-file.mjs';
import { inspectProjects, inspectRepositoryPath, installSpec, packageLayoutProblem } from '../../projects/application/inspect-projects.mjs';
import { listSessions, withLinkUsers } from './session.mjs';
import { LIVE_STATES } from '../../../shared/domain/session-states.mjs';
import { inspectGitSource, listGitRefs, readHead, readRef } from '../../source/infrastructure/git-sources.mjs';
import { pruneCache } from '../../housekeeping/application/cache-prune.mjs';
import { stageGitSource } from '../../source/infrastructure/git-sources.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { dependenciesCached, dependencyKey } from '../../source/infrastructure/deps-cache.mjs';
import { withDependencyKeyCache } from '../../source/infrastructure/dependency-key-cache.mjs';
import { loadConfigurationContract, requiredFields } from '../../projects/infrastructure/config-contracts.mjs';
import { resolveConfiguration } from '../../projects/application/configuration.mjs';
import { cachedIndex, resolveNode } from '../../toolchain/infrastructure/node-runtime.mjs';
import { readUserNpmrc, resolveRegistryUrl, tokenKeyFor, pingRegistry, projectRegistryConfig, vaultTokenApplies } from '../../source/infrastructure/registry.mjs';
import { resolveCliSecrets } from '../../settings/infrastructure/secrets.mjs';
import { getSettings } from '../../settings/infrastructure/settings.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { gitBlobFact, packageEvidence, runnerManifestEvidence, runnerSourceHash } from '../../source/infrastructure/source-evidence.mjs';
import { computeConfigDigest, computeSessionPlanDigest, configDigestParts } from '../domain/plan-digest.mjs';
import { getPlanDigestKey } from '../infrastructure/plan-digest-key.mjs';
import { argumentVariables } from '../../build/infrastructure/angular-mfe-web.mjs';
import { toolSearchDirs, windowsChildEnv } from '../../toolchain/infrastructure/toolchains.mjs';
import { androidProfile, chooseTarget, findTarget, listTargets } from '../../devices/infrastructure/devices.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { ANDROID_USER_CHOICE } from '../../devices/infrastructure/android/android-profiles.mjs';
import { chooseDeviceHost } from '../../device-route/infrastructure/device-host.mjs';
import { forgetToolProbes, javaProbe, xcodeProbe } from '../../toolchain/infrastructure/tool-probes.mjs';
import { XCODE_PROBLEMS } from '../../toolchain/infrastructure/xcode.mjs';
import { caFile } from '../../toolchain/infrastructure/corporate-ca.mjs';
import { commandText, expandArguments, hasFixedPort, nativeChoice } from '../../../shared/domain/pipeline.mjs';
import { fixedPortConflict } from './port-conflict.mjs';
import { appVersionOf } from '../../projects/domain/version-label.mjs';
import { DEPENDENCY_DOWNLOAD, GIB, diskVerdict, gibText, registryFailure, whatOf } from '../../toolchain/domain/check-copy.mjs';
const DEVICE_ID = /^[A-Za-z0-9._:-]{1,128}$/;

// Measured on real builds: Android finished from ~5 GiB free, Xcode failed mid-build below 8.
const NATIVE_BUILD_MIN_GIB = { android: 5, ios: 8 };
const exec = promisify(execFile);
const revisionFiles = new Map();
// An inspection reads blobs of one exact commit, so its result never changes for that commit: repeated plans reuse it.
const inspections = new Map();
export function inspectedRevision(checkout, sha, bare = false) {
  const key = `${checkout}\0${sha}`;
  if (!inspections.has(key)) {
    if (inspections.size >= 16) inspections.delete(inspections.keys().next().value);
    inspections.set(key, (bare ? inspectProjects({ checkout, sha }) : inspectRepositoryPath(checkout, sha)).catch(error => { inspections.delete(key); throw error; }));
  }
  return inspections.get(key);
}
/** How this commit's dependencies install; Plan and Start both ask here so the dependency key is the same. */
export async function installFor(repository, sha, projectContract, sourceRoot = repository.checkoutPath) {
  const { packageLayout } = await inspectedRevision(sourceRoot, sha, sourceRoot !== repository.checkoutPath);
  return installSpec(packageLayout, repository.manifest.packageRoot ?? '.', projectInstallCommand(projectContract));
}
export async function readRevisionFile(checkout, sha, name, optional = false) {
  const key = JSON.stringify([checkout, sha, name]);
  if (!revisionFiles.has(key)) {
    const git = await resolveBinary('git');
    const options = { timeout: 20000, maxBuffer: 4 * 1024 * 1024, env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } };
    const prefix = ['--literal-pathspecs', '-C', checkout];
    const listing = (await exec(git, [...prefix, 'ls-tree', '-z', sha, '--', name], options)).stdout;
    let value = null;
    if (listing) {
      const record = /^(100(?:644|755) blob [a-f0-9]{40,64})\t([^\0]+)\0$/.exec(listing);
      if (!record || record[2] !== name) throw Object.assign(new Error(), { code: 'CONTRACT_DRIFT' });
      value = (await exec(git, [...prefix, 'show', `${sha}:${name}`], options)).stdout;
    }
    if (value !== null && Buffer.byteLength(value) > 256 * 1024) return value;
    if (revisionFiles.size >= 64) revisionFiles.delete(revisionFiles.keys().next().value);
    revisionFiles.set(key, value);
  }
  const value = revisionFiles.get(key);
  if (value === null && !optional) throw Object.assign(new Error(), { code: 'CONTRACT_DRIFT' });
  return value;
}

/** The version a plan shows: read by the same rule as the session start (the folder for Live Reload, the commit for a Branch). */
export async function shownVersionOf(root, source, packageRoot) {
  const version = source ? appVersionOf(await readPackageText(root, source, packageRoot ?? '.').catch(() => null)) : undefined;
  return version ? { appVersion: version } : {};
}

/** The project's package.json as the version a selection means reads it: from disk for the working folder, from the commit otherwise (cached per commit, one read). */
export async function readPackageText(root, source, packageRoot = '.') {
  const name = path.posix.join(packageRoot, 'package.json');
  return source.mode === 'local' ? readProjectFile(root, name) : readRevisionFile(root, source.sha, name, true);
}

/**
 * The contract text of the version a selection means: the file as it is on disk for the working folder (so a
 * contract just saved runs before it is committed), the committed file for a branch.
 */
export async function readContractText(root, source, packageRoot = '.') {
  const name = path.posix.join(packageRoot, PROJECT_CONTRACT_FILE);
  return source.mode === 'local' ? readProjectFile(root, name) : readRevisionFile(root, source.sha, name, true);
}

const UNREACHABLE_STATES = ['OFFLINE', 'UNAVAILABLE', 'DISCONNECTED'];
const NOT_READY_ISSUES = { UNAUTHORIZED: 'DEVICE_NOT_READY', CONNECTING: 'DEVICE_NOT_READY', NO_PERMISSIONS: 'DEVICE_NO_PERMISSIONS' };
const usableTargets = targets => targets.filter(target => !['IMAGE_MISSING', ...Object.keys(NOT_READY_ISSUES), ...UNREACHABLE_STATES].includes(target.state));
const notReady = code => issue(code, errorMessages[code]);
const linksKey = links => JSON.stringify((links ?? []).map(link => [link.repositoryId, link.sourceMode, link.ref ?? '']).sort());
const RUNNING_STATES = new Set([...LIVE_STATES].filter(state => !['STOPPING', 'STOP_FAILED'].includes(state)));

/** What a start means, as one key: the same key is the same session. The device stays as asked (Automático is not any device). */
export const intentKey = input => JSON.stringify([input.repositoryId, input.stage, input.platform, input.variant ?? '', input.sourceMode ?? 'local', input.ref ?? '', input.device ?? '', input.androidUser ?? '', linksKey(input.links)]);

/** The commit a selection means now, as the checkout knows it (never the network); undefined when it cannot be read. */
async function currentCommit(root, input) {
  const registered = await findRepository(root, input.repositoryId, { optional: true });
  if (!registered) return undefined;
  const { checkoutPath } = forSourceMode(registered, input.sourceMode ?? 'local');
  return (await (input.sourceMode === 'ref' ? readRef(checkoutPath, input.ref) : readHead(checkoutPath)).catch(() => null))?.sha;
}

/**
 * The session in progress that already is exactly what this selection would start: the same project, code (down to the commit), environment, variant and platform, and on a device the same device and profile.
 * A second one would only spend the same resources, and on one device it would take the other out of sight. Anything that differs (another device, branch, a branch with a new commit, environment) is free to start.
 * `also` adds sessions the disk does not list yet (accepted, still starting); `liveState` gives the state a running one holds before it is saved.
 * @returns {Promise<{ id: string, state: string } | null>}
 */
export async function findIdenticalSession(root, input, { deviceList = listTargets, commitSha, also = [], liveState = () => undefined } = {}) {
  const selection = { sourceMode: input.sourceMode ?? 'local', variant: input.variant ?? '' };
  const known = new Map((await listSessions(root)).map(session => [session.id, session]));
  for (const extra of also) known.set(extra.id, { ...known.get(extra.id), ...extra });
  let candidates = [...known.values()].filter(session => !session.install && RUNNING_STATES.has(liveState(session.id) ?? session.state) && session.repositoryId === input.repositoryId && session.stage === input.stage
    && session.platform === input.platform && (session.variant ?? '') === selection.variant && sameVersion(versionOf(session), { sourceMode: selection.sourceMode, ref: input.ref })
    && linksKey(session.intent?.links) === linksKey(input.links) && (session.intent?.androidUser ?? '') === (input.androidUser ?? ''));
  if (!candidates.length) return null;
  const sha = commitSha ?? await currentCommit(root, input);
  // A session that has no commit yet is still being accepted: it counts, and a moved branch is a new session.
  candidates = candidates.filter(session => !session.commitSha || !sha || session.commitSha === sha);
  const found = input.platform === 'web' ? candidates[0] : await sameDevice(candidates, input, deviceList);
  return found ? { id: found.id, state: liveState(found.id) ?? found.state } : null;
}

async function sameDevice(candidates, input, deviceList) {
  const device = chooseTarget(await deviceList(input.platform).catch(() => []), input.device);
  return candidates.find(session => device ? session.device?.id === device.id || session.intent?.device === device.id : session.intent?.device === input.device);
}

/** The live session of a project that serves an address in the given version (any version when none is given); never a stopped one. */
export async function runningProvider(root, repositoryId, version) {
  return runningIn(await listSessions(root), repositoryId, version);
}
const liveOf = (sessions, repositoryId) => sessions.filter(session => session.repositoryId === repositoryId && ['RUNNING', 'APP_READY'].includes(session.state) && typeof session.remoteUrl === 'string');
const runningIn = (sessions, repositoryId, version) => liveOf(sessions, repositoryId).find(session => !version || sameVersion(versionOf(session), version));
const portOf = session => Number(session.port) || Number(/:(\d+)\//.exec(session.remoteUrl ?? '')?.[1]) || null;
/** How a version reads on screen: a ref by its name, the working folder by its branch. */
const versionText = (version, branch) => version.sourceMode === 'ref' ? version.ref : branch && branch !== 'DETACHED' ? `${branch} · local` : 'local';
/** The version a session runs, as a link intent states it. */
export const versionOf = session => session.intent?.sourceMode === 'ref' && session.intent.ref ? { sourceMode: 'ref', ref: session.intent.ref } : { sourceMode: 'local' };
/** The working folder counts as one version whatever branch it is on; a ref is the same version only under the same name. */
export const sameVersion = (a, b) => a.sourceMode === b.sourceMode && (a.sourceMode === 'local' || a.ref === b.ref);
/**
 * Registered projects other than the consumer whose local contract provides a name the consumer requires, each with
 * the requires item it serves, the one web environment it would start in (null when it has none or several) and the
 * session already running it in the chosen version, if any, and every live session of the project. Nothing needs to be running. The contract is the one
 * of the version chosen for that project (`versions`: repositoryId to link intent), the working folder by default.
 */
async function providersFor(root, consumerId, document, versions = new Map()) {
  const wanted = requirements(document);
  if (!wanted.length) return [];
  const providers = [];
  const registered = await listRepositories(root);
  const sessions = await listSessions(root);
  const withUsers = withLinkUsers(sessions);
  for (const repository of registered) {
    if (repository.id === consumerId) continue;
    const local = forSourceMode(repository, 'local');
    const version = versions.get(repository.id);
    const name = path.posix.join(repository.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE);
    let contract;
    try {
      contract = parseProjectContract(version?.sourceMode === 'ref'
        ? await readContractText(local.checkoutPath, { mode: 'ref', ...await readRef(local.checkoutPath, version.ref) }, repository.manifest.packageRoot ?? '.')
        : await readProjectFile(local.checkoutPath, name));
    }
    catch { continue; /* a project whose contract cannot be read offers nothing */ }
    const matches = wanted.filter(item => item.name === contract?.provides?.name);
    if (matches.length !== 1) continue;
    const cells = configuredCells(contract).filter(cell => cell.platform === 'web');
    providers.push({ repository, input: matches[0], provides: contract.provides, web: cells.length === 1 ? cells[0] : null,
      running: runningIn(sessions, repository.id, version),
      live: liveOf(withUsers, repository.id).map(session => ({ ...session, users: (session.usedBy ?? []).map(user => registered.find(item => item.id === user.repositoryId)?.manifest.displayName ?? user.repositoryId) })) });
  }
  return providers;
}
/** Every marked project, bound to its own requires item; a project that cannot serve this app, or has no single web environment, is refused. */
export async function resolveLinks(root, document, links, consumerId) {
  // A ref that vanished since the plan is a failure of that project, named, not a contract that "does not match".
  for (const link of links.filter(item => item.sourceMode === 'ref')) {
    const registered = await findRepository(root, link.repositoryId, { optional: true });
    if (registered) await readRef(forSourceMode(registered, 'local').checkoutPath, link.ref).catch(() => { throw new RunnerError('LINKED_PROVIDER_FAILED', { provider: registered.manifest.displayName, reason: `a versão ${link.ref} não existe mais.` }); });
  }
  const offered = links.length ? await providersFor(root, consumerId, document, new Map(links.map(link => [link.repositoryId, link]))) : [];
  for (const link of links) if (!offered.some(item => item.repository.id === link.repositoryId)) throw new RunnerError('REMOTE_LINK_UNVERIFIED', await linkRefusal(root, link));
  const providers = links.map(link => {
    const provider = offered.find(item => item.repository.id === link.repositoryId);
    requireCondition(provider.web, 'REMOTE_LINK_PROVIDER_ENVIRONMENT', { provider: provider.repository.manifest.displayName });
    return { ...provider, version: { sourceMode: link.sourceMode, ...(link.ref ? { ref: link.ref } : {}) } };
  });
  requireCondition(new Set(providers.map(provider => provider.input.name)).size === providers.length, 'REMOTE_LINK_DUPLICATE');
  return providers;
}
/** Why a marked project cannot serve this app, in the person's words: which project, which version, what it lacks. */
async function linkRefusal(root, link) {
  const registered = await findRepository(root, link.repositoryId, { optional: true });
  if (!registered) return { reason: 'o projeto escolhido não está mais cadastrado.' };
  const version = link.sourceMode === 'ref' ? `a versão ${link.ref}` : 'a pasta do projeto';
  const contract = await contractOfSelection(forSourceMode(registered, 'local'), link).catch(() => undefined);
  if (contract === undefined) return { provider: registered.manifest.displayName, reason: `não foi possível ler a configuração do Runner em ${version}.` };
  return { provider: registered.manifest.displayName, reason: contract ? `${version} não oferece nada que este app use.` : `${version} não tem a configuração do Runner.` };
}
/** The contract of the version a selection means, read the way Plan and Start read it; null when the version has none. */
async function contractOfSelection(repository, selection) {
  const mode = selection.sourceMode ?? 'local';
  // Only the commit and the contract text are needed here: no working-tree status and no branch reconciliation.
  const source = { mode, ...(mode === 'ref' ? await readRef(repository.checkoutPath, selection.ref) : await readHead(repository.checkoutPath)) };
  if (!/^[a-f0-9]{40,64}$/.test(source.sha)) return null;
  return parseProjectContract(await readContractText(source.root ?? repository.checkoutPath, source, repository.manifest.packageRoot ?? '.'));
}
/**
 * "Projetos ligados": one row per requires item of the selected version that some registered project offers, with the
 * projects whose local contract provides that name (running or not). Same rule Plan and Start enforce (resolveLinks), so the selector
 * never offers a link they would refuse.
 */
export async function linkableProjects(root, selection) {
  const registered = await findRepository(root, selection?.repositoryId, { optional: true });
  if (!registered) return [];
  const repository = forSourceMode(registered, selection.sourceMode ?? 'local');
  const consumer = await contractOfSelection(repository, selection);
  const providers = await providersFor(root, repository.id, consumer);
  // The folder's branch and unsaved changes: what "como está agora" means for each project.
  for (const provider of providers) {
    const refs = await listGitRefs(forSourceMode(provider.repository, 'local').checkoutPath).catch(() => null);
    provider.current = { branch: refs?.current?.name ?? null, changes: refs?.changes ?? 0 };
  }
  return requirements(consumer).map(item => ({ name: item.name, variable: item.variable,
    providers: providers.filter(provider => provider.input.name === item.name).map(({ repository: provider, provides, web, live, current }) =>
      ({ repositoryId: provider.id, name: provider.manifest.displayName, label: provides.label ?? provider.manifest.displayName, startable: Boolean(web), current,
        running: live.map(session => ({ id: session.id, version: versionOf(session), ...(session.commit?.branch ? { branch: session.commit.branch } : {}),
          ...(portOf(session) ? { port: portOf(session) } : {}), ...(session.createdAt ? { since: session.createdAt } : {}), users: session.users })) })) }))
    .filter(row => row.providers.length);
}
/**
 * What the selected version lets people choose: environments, variants and platforms as the contract at that
 * version declares them (the same overlay Plan and Start apply), falling back to what registration saw. With a
 * contract, `contract` also says which environment, variant and platform combinations it configures.
 */
export async function sessionOptions(root, selection) {
  const registered = await findRepository(root, selection?.repositoryId, { optional: true });
  if (!registered) return null;
  const repository = forSourceMode(registered, selection.sourceMode ?? 'local');
  const options = (manifest, document) => ({ stages: manifest.stages, platforms: manifest.platforms ?? {}, variants: manifest.variants ?? [],
    ...(document ? { contract: {
      names: { environments: Object.fromEntries(Object.entries(document.environments).map(([id, item]) => [id, item.name ?? id])),
        variants: Object.fromEntries(Object.entries(document.variants ?? {}).map(([id, item]) => [id, item.name ?? id])) },
      availability: availability(document), provides: document.provides ?? null, requires: document.requires ?? [] } } : {}) });
  try {
    const document = await contractOfSelection(repository, selection);
    const result = options(withContractEnvironments(withContractPlatforms(registered.manifest, document), document), document);
    if (document) return result;
    return { stages: {}, platforms: {}, variants: [], noConfiguration: true };
  } catch (error) {
    const reason = error?.code === 'PROJECT_CONTRACT_INVALID' ? contractProblemText(error.details) : 'não foi possível ler o arquivo desta versão';
    return { ...options(registered.manifest), unreadable: reason };
  }
}

const KNOWN_CODES = new Set([
  'ADAPTER_NOT_INSTALLED', 'PROJECT_WEB_UNSUPPORTED', 'PACKAGE_LAYOUT_UNSUPPORTED', 'MANIFEST_INVALID', 'REGISTRATION_INVALID', 'SOURCE_MODE_INVALID', 'SOURCE_REF_REQUIRES_REF_MODE',
  'GIT_REF_INVALID', 'GIT_REFERENCE_UNAVAILABLE', 'BRANCH_REMOTE_UNREACHABLE', 'BRANCH_REMOTE_ACCESS_DENIED', 'BRANCH_NOT_FOUND', 'BINARY_NOT_FOUND',
  'NODE_VERSION_UNRESOLVED', 'NODE_RUNTIME_MISSING', 'STAGE_UNSUPPORTED', 'PLATFORM_UNSUPPORTED',
  'CONFIG_INVALID', 'SECRET_STORAGE_UNAVAILABLE', 'REGISTRY_AUTH_MISSING', 'REGISTRY_UNREACHABLE',
  'DISK_LOW', 'DISK_SPACE_CRITICAL', 'DISK_BUDGET_INSUFFICIENT', 'PORT_IN_USE', 'CONTRACT_DRIFT',
  'GIT_ARCHIVE_FAILED', 'GIT_ARCHIVE_UNSAFE', 'PATH_ESCAPE', 'PREFLIGHT_STALE', 'RUNNER_SOURCE_UNVERIFIABLE', 'AVD_IMAGE_MISSING', 'PROJECT_CONTRACT_INVALID', 'PIPELINE_SCRIPT_MISSING', 'PROJECT_PLATFORM_NOT_CONFIGURED', 'ANDROID_FLAVOR_REQUIRED', 'IOS_SCHEME_REQUIRED',
]);

const pending = message => ({ status: 'pending', message });
const missingTools = { java: { name: 'Java', installId: 'jdk' }, xcodebuild: { name: 'Xcode' }, pod: { name: 'CocoaPods', installId: 'cocoapods' } };
const commits = count => `${count} ${count === 1 ? 'commit' : 'commits'}`;
const COMMIT_DATE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
/** The branch could not be refreshed from the server: says which version runs instead, so the person knows what they are testing. */
const staleBranchMessage = (branch, source) => `Não foi possível atualizar a ${branch} do servidor (${source.accessDenied ? 'o servidor recusou o acesso' : 'sem conexão com o servidor'}). Vai rodar a última versão baixada: ${source.sha.slice(0, 7)}, de ${new Date(source.lastCommit.committedAt).toLocaleString('pt-BR', COMMIT_DATE).replace(',', ' às')}. Conecte-se e clique em Verificar para pegar a mais recente.`;
const divergedMessage = split => `A branch local está${split ? ` ${commits(split.ahead)} à frente e ${commits(split.behind)} atrás do remoto` : ' em outro caminho que o remoto'}; vou usar a local. Para usar o remoto, atualize a branch na pasta do projeto.`;
const issue = (code, message, status = 'blocked') => ({ status, code, message });
const androidProfileProblems = {
  ANDROID_PROFILE_NOT_FOUND: 'O perfil escolhido não existe neste aparelho. Escolha outro perfil (de trabalho ou pessoal).',
  ANDROID_PROFILE_PAUSED: 'O perfil de trabalho está pausado. Ative-o no aparelho e verifique de novo.',
};

const CHECK_LABELS = { branch: 'Versão do código', node: 'Node', registry: DEPENDENCY_DOWNLOAD, config: 'Configuração', stage: 'Ambiente',
  workspace: 'Dependências', remote: 'Outro projeto', platform: 'Plataforma', disk: 'Disco', port: 'Porta' };

// Do not return exception messages: they may include commands, paths or secrets. Codes and names are safe.
function diagnostic(id, error) {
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


/** Only an app served by the Runner (Desenvolver or Testar uma branch) on a physical iPhone loads from this Mac over the network; every Android uses `adb reverse`. An installed app is complete on the device. */
export const reachesMacOverLan = (selection, target) => selection.platform === 'ios' && !selection.install && Boolean(target.physical);

/**
 * Read-only preflight for a RunIntent. A BLOCKED report includes a diagnostic
 * fingerprint, but no valid PlanDigest. The final digest requires proof of the
 * staged commit, dependencyKey and materialized config digest.
 */
const SHOWN_PLAN_MS = 30000;
/** The last READY plan of each choice, in this process: Start reuses it instead of asking git, the registry and the devices again. */
const shownPlans = new Map();

export async function planSession(input, options = {}) {
  const {
    root = dataDir, env = process.env, secretBridge, platform = process.platform,
    portProbe = portFree, portConflict = fixedPortConflict, runtimeResolver = resolveNode,
    stageSource = stageGitSource, fingerprintDependencies = dependencyKey,
    toolProbes = { java: () => javaProbe(), xcode: () => xcodeProbe() }, deviceList = listTargets,
    registryPing = pingRegistry, diskStat = async directory => ({ bavail: await freeBytesOf(directory), bsize: 1 }), pruneSafe = pruneCache, deviceHost = chooseDeviceHost, install = input?.install === true,
  } = options;
  // "Verificar de novo" and a window coming back to focus ask for fresh probes: an Xcode updated meanwhile, a switched selection, a Java installed by hand.
  if (input?.fresh === true) forgetToolProbes();
  if (env === process.env) await detectSystemProxy();
  requireCondition(input?.device === undefined || input.device === null || input.device === '' || (typeof input.device === 'string' && DEVICE_ID.test(input.device)), 'COMMAND_INVALID', { field: 'device', reason: 'o identificador do aparelho tem caracteres que nenhum aparelho usa; escolha-o na lista de aparelhos.' });
  const selection = {
    repositoryId: input?.repositoryId,
    stage: input?.stage,
    platform: input?.platform,
    variant: input?.variant ?? '',
    sourceMode: input?.sourceMode ?? 'local',
    ref: input?.ref,
    ...(input?.branchSide === 'local' || input?.branchSide === 'remote' ? { branchSide: input.branchSide } : {}),
    ...(typeof input?.device === 'string' && input.device ? { device: input.device } : {}),
    ...(ANDROID_USER_CHOICE.test(String(input?.androidUser)) ? { androidUser: String(input.androidUser) } : {}),
    ...(Array.isArray(input?.links) && input.links.length ? { links: input.links.filter(link => typeof link?.repositoryId === 'string').map(({ repositoryId, sourceMode, ref }) => ({ repositoryId, sourceMode: sourceMode === 'ref' ? 'ref' : 'local', ...(sourceMode === 'ref' && typeof ref === 'string' ? { ref } : {}) })) } : {}),
  };
  const shownKey = JSON.stringify([root, selection, install]);
  // Start asks again right after the screen showed this plan: what it read a moment ago stands, and Start itself re-reads the commit, the dependencies and the variables.
  const shownPlan = options.reuseShown === true && input?.fresh !== true ? shownPlans.get(shownKey) : undefined;
  if (shownPlan && Date.now() - shownPlan.at < SHOWN_PLAN_MS) return shownPlan.report;
  // A native session loads the project's dev server through the Runner (Desenvolver: the folder, Testar uma branch: a fixed branch); installing leaves a complete app that does not.
  const served = selection.platform !== 'web' && !install;
  const items = [];
  const evidence = { selection };
  let nativeFacts = null;
  let chosenDevice = null;
  let repository, gitSource, sourceRoot, contract, selectedPackageText, nodeRuntime, runProfile, registryCheck, npmHost, projectContract, projectContractText, pipelineVariables, projectRun;
  // The commands as the session runs them: the contract's variables replaced, the port once it is observed.
  const showPipeline = (server = {}) => {
    const shown = argv => commandText(expandArguments(argv, { ...pipelineVariables, ...server }));
    evidence.pipeline = { steps: (runProfile?.steps ?? []).map(shown), start: runProfile?.command ? shown(runProfile.command) : null };
  };

  // Durations stay outside items and fingerprints: they explain a slow Plan without making it non-deterministic.
  const timings = {};
  async function check(id, action) {
    const started = performance.now();
    try { items.push({ id, ...await action() }); }
    catch (error) { items.push({ id, ...diagnostic(id, error) }); }
    finally { timings[id] = Math.round(performance.now() - started); }
  }

  const branchPending = what => items.find(item => item.id === 'branch')?.status === 'blocked'
    ? `Corrija a versão do código para conferir ${what}.` : `Escolha a versão do código para conferir ${what}.`;

  await check('branch', async () => {
    if (typeof selection.repositoryId !== 'string' || !selection.repositoryId) {
      return issue('ADAPTER_NOT_INSTALLED', 'Escolha um projeto cadastrado.');
    }
    const registered = await findRepository(root, selection.repositoryId, { optional: true });
    repository = registered && forSourceMode(registered, selection.sourceMode);
    if (!repository) return issue('ADAPTER_NOT_INSTALLED', 'Esse projeto não está cadastrado.');
    gitSource = await inspectGitSource(repository.id, repository.checkoutPath, {
      'source-mode': selection.sourceMode, [`${repository.id}-ref`]: selection.ref, fetch: selection.sourceMode === 'ref', prefer: selection.branchSide,
    });
    sourceRoot = gitSource.root ?? repository.checkoutPath;
    if (!/^[a-f0-9]{40,64}$/.test(gitSource.sha)) {
      return pending('Atualize as versões do projeto antes de verificar de novo.');
    }
    let packageName;
    // Independent git reads of the same commit run together: each one is a process spawn.
    const [packageRead, contractRead] = await Promise.allSettled([
      readRevisionFile(sourceRoot, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', 'package.json')),
      readContractText(sourceRoot, gitSource, repository.manifest.packageRoot ?? '.'),
    ]);
    try {
      if (packageRead.status === 'rejected') throw packageRead.reason;
      selectedPackageText = packageRead.value;
      packageName = JSON.parse(selectedPackageText).name;
    } catch (error) {
      if (error instanceof SyntaxError || error.code === 128) return issue('CONTRACT_DRIFT', 'O package.json desta versão do código está ausente ou inválido.');
      throw error;
    }
    // The registered folder is the project: a version whose package.json names another package is another repository's code.
    if (packageName !== repository.manifest.repositoryPackageName) return issue('CONTRACT_DRIFT', `Esta versão do código traz o package.json de ${packageName || 'um pacote sem nome'}, mas a pasta cadastrada é do projeto ${repository.manifest.repositoryPackageName}. Confira a branch escolhida ou a pasta cadastrada.`);
    if (contractRead.status === 'rejected') throw contractRead.reason;
    projectContractText = contractRead.value;
    projectContract = parseProjectContract(projectContractText);
    repository = { ...repository, manifest: withContractEnvironments(withContractPlatforms(repository.manifest, projectContract), projectContract) };
    projectRun = resolveProjectRun(projectContract, { environment: selection.stage, variant: selection.variant, platform: selection.platform }, { scripts: JSON.parse(selectedPackageText)?.scripts ?? {} });
    runProfile = resolveRunProfile(repository, selection, projectRun.profile, selectedPackageText, { contract: Boolean(projectContract) });
    evidence.commitSha = gitSource.sha;
    evidence.gitMode = gitSource.mode;
    pipelineVariables = { MR_ENVIRONMENT: selection.stage, MR_PLATFORM: selection.platform, MR_VARIANT: selection.variant ?? '' };
    const { missing } = projectRun;
    if (missing.length) return issue('PIPELINE_SCRIPT_MISSING', `${missing.length > 1 ? 'Os scripts' : 'O script'} ${missing.map(name => `"${name}"`).join(', ')} ${missing.length > 1 ? 'não existem' : 'não existe'} no package.json desta versão do código. Escolha scripts que existam no projeto, no ${PROJECT_CONTRACT_FILE}.`);
    if (projectContract && !projectRun.declared && Object.hasOwn(projectContract.environments, selection.stage) && (!projectContract.variants || Object.hasOwn(projectContract.variants, selection.variant))) {
      return issue('PROJECT_PLATFORM_NOT_CONFIGURED', projectRun.reason);
    }
    showPipeline();
    // Any branch or commit runs: the selected commit is inspected below instead of the one seen at registration.
    if (repository.manifest.kind === 'app') {
      const inspected = await inspectedRevision(sourceRoot, gitSource.sha, sourceRoot !== repository.checkoutPath);
      const app = inspected.apps.find(item => item.name === repository.manifest.angularProject &&
        item.packageRoot === repository.manifest.packageRoot && item.projectRoot === repository.manifest.projectRoot);
      if (app?.capabilities.web !== 'STRUCTURE_VERIFIED') return issue('PROJECT_WEB_UNSUPPORTED', 'O Runner não encontrou como rodar este app na Web (faltam os alvos serve e build do Angular/Ionic).');
      nativeFacts = app?.native ?? null;
      const layoutProblem = packageLayoutProblem(inspected, app);
      if (layoutProblem) return issue('PACKAGE_LAYOUT_UNSUPPORTED', `O layout de dependências deste app não é suportado: ${layoutProblem}.`);
    }
    const packageSource = packageEvidence(selectedPackageText, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', 'package.json'));
    const runnerRoot = fileURLToPath(new URL('../../../../', import.meta.url));
    evidence.runnerSourceHash = await runnerSourceHash(runnerRoot);
    evidence.sourceGraph = { schemaVersion: 1, inspectorVersion: 2, fileSha256: packageSource.fileSha256,
      runnerFiles: await runnerManifestEvidence(runnerRoot, repository.manifest, root), facts: packageSource.facts };
    if (projectContractText !== null) evidence.sourceGraph.facts.push(gitBlobFact(projectContractText, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE), 'project-contract'));
    const warnings = [
      ...(gitSource.offline ? [staleBranchMessage(selection.ref ?? gitSource.branch, gitSource)] : []),
      ...(gitSource.resolution === 'diverged' ? [divergedMessage(gitSource.split)] : []),
    ];
    if (warnings.length) return { status: 'warn', ...(gitSource.offline ? { code: gitSource.accessDenied ? 'BRANCH_REMOTE_ACCESS_DENIED' : 'BRANCH_REMOTE_UNREACHABLE' } : {}), message: warnings.join(' ') };
    return { status: 'ok', quiet: true, message: 'Código encontrado.' };
  });

  await check('node', async () => {
    if (!repository || !evidence.commitSha) return pending(branchPending('a versão do Node'));
    // The published list of Node versions, cached for a day; offline, an older cached copy still names the version to install.
    const indexProvider = async (runtimeDir, indexEnv, ca) => {
      try { return await cachedIndex(runtimeDir, indexEnv, ca); }
      catch {
        try {
          const index = JSON.parse(await readFile(path.join(runtimeDir, 'index.json'), 'utf8'));
          if (Array.isArray(index)) return index;
        } catch { /* No local copy either. */ }
      }
      throw Object.assign(new Error(), { code: 'NODE_VERSION_UNRESOLVED' });
    };
    const parent = await ownedPath(root, 'preflight');
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const temporary = await mkdtemp(path.join(parent, 'node-'));
    try {
      await writeFile(path.join(temporary, 'package.json'), selectedPackageText, { flag: 'wx', mode: 0o600 });
      const nodeManifest = withContractNode(repository.manifest, projectContract);
      const nodeKind = nodeManifest.nodeVersionSource?.kind;
      const nodeVersionFile = nodeKind === 'engine' || nodeKind === 'fixed' ? null : nodeKind === 'node-version' ? '.node-version' : '.nvmrc';
      const nodeVersionPath = nodeVersionFile && path.posix.join(repository.manifest.packageRoot ?? '.', nodeVersionFile);
      const content = nodeVersionPath ? await readRevisionFile(sourceRoot, evidence.commitSha, nodeVersionPath, true) : null;
      if (content !== null) {
        evidence.sourceGraph?.facts.push(gitBlobFact(content, evidence.commitSha, nodeVersionPath, 'node-runtime'));
        await writeFile(path.join(temporary, nodeVersionFile), content, { flag: 'wx', mode: 0o600 });
      }
      try { nodeRuntime = await runtimeResolver(temporary, nodeManifest, { env, runtimeDir: path.join(root, 'runtimes'), indexProvider }); }
      catch (error) {
        // The Runner installs the Node the project declares when the session starts, so an exact missing version is information, not a blocker.
        const version = error?.code === 'NODE_RUNTIME_MISSING' ? error.details?.version : undefined;
        if (error?.code === 'NODE_RUNTIME_MISSING' && typeof version === 'string' && /^\d+(\.\d+)?$/.test(version)) {
          return issue('NODE_RUNTIME_MISSING', `O Node ${version} não está instalado e o Runner não alcançou a lista de versões para instalar a mais recente dele. Confira a conexão e verifique de novo.`);
        }
        if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw error;
        evidence.nodeVersion = version;
        return { status: 'warn', message: `O Node ${version} será instalado ao iniciar a sessão.` };
      }
      evidence.nodeVersion = nodeRuntime.version;
      return { status: 'ok', message: `Node ${nodeRuntime.version} pronto para este projeto.` };
    } finally { await rm(temporary, { recursive: true, force: true }); }
  });

  await check('registry', async () => {
    if (!repository) return pending('Escolha um projeto para conferir o acesso aos pacotes npm.');
    const npmrc = await readUserNpmrc({ env });
    const npmrcPath = path.posix.join(repository.manifest.packageRoot ?? '.', '.npmrc');
    const projectNpmrc = evidence.commitSha ? await readRevisionFile(sourceRoot, evidence.commitSha, npmrcPath, true) : null;
    if (projectNpmrc !== null && evidence.sourceGraph) evidence.sourceGraph.facts.push(gitBlobFact(projectNpmrc, evidence.commitSha, npmrcPath, 'registry'));
    let project;
    try { project = evidence.commitSha ? projectRegistryConfig(projectNpmrc) : { scopes: {} }; }
    catch { return issue('CONFIG_INVALID', 'O .npmrc do projeto declara um registro npm inválido. Use um endereço https:// sem usuário e senha.'); }
    let registry;
    try { registry = resolveRegistryUrl({ npmrc, env, project, configured: (await getSettings(root)).registryUrl }); }
    catch { return issue('CONFIG_INVALID', 'O endereço do registro npm é inválido (use https://).'); }
    // Only the endpoint is hashed, never npmrc, token or credentials.
    evidence.registry = registry;
    npmHost = new URL(registry).host;
    const settings = await getSettings(root);
    const vaultToken = vaultTokenApplies(registry) ? (await resolveCliSecrets('registry/default', ['TOKEN'], { env, root })).TOKEN
      ?? (secretBridge ? await secretBridge.get('registry/default', 'TOKEN') : undefined) : undefined;
    const token = vaultToken ?? npmrc[tokenKeyFor(registry)];
    evidence.registryCredentialPresent = typeof token === 'string' && token.length > 0;
    if (!nodeRuntime?.nodePath || !nodeRuntime?.npmCliPath) return { status: 'warn', waiting: true, message: 'O acesso ao registro npm será conferido depois que o Node for instalado.' };
    const trusted = await caFile(root);
    const pingEnv = trusted ? { ...env, NODE_EXTRA_CA_CERTS: trusted, npm_config_cafile: trusted } : env;
    const ping = () => registryPing({ registryUrl: registry, node: nodeRuntime, token, npmrc, env: pingEnv, root,
      allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation });
    registryCheck = async ({ dependenciesStored } = {}) => {
    let result = await ping();
    // One retry: a single slow answer on a corporate network should not block the plan.
    if (result.status !== 'ok' && result.code !== 'REGISTRY_AUTH_MISSING') result = await ping();
    if (result.status === 'ok') return { status: 'ok', message: `${npmHost} respondeu.` };
    const refused = result.code === 'REGISTRY_AUTH_MISSING';
    evidence.registryUnavailable = refused ? 'REGISTRY_AUTH_MISSING' : 'REGISTRY_UNREACHABLE';
    if (refused) return { status: 'blocked', code: 'REGISTRY_AUTH_MISSING', message: `${npmHost} recusou o acesso. Informe o token em Ajustes.` };
    // The stored dependencies are known only after the key is computed: until then the item can only say the registry is silent.
    return dependenciesStored === false
      ? issue('REGISTRY_UNREACHABLE', `${registryFailure(npmHost).message} As dependências deste commit ainda não foram baixadas.`)
      : issue('REGISTRY_UNREACHABLE', registryFailure(npmHost).message, 'warn');
    };
    return { status: 'warn', message: 'Aguardando a conferência das dependências para testar o acesso ao registro npm.' };
  });

  await check('config', async () => {
    if (!repository) return pending('Escolha um projeto para conferir a configuração.');
    const variants = repository.manifest.variants;
    if (variants.length && !variants.includes(selection.variant)) return issue('CONFIG_INVALID', `Selecione a variante: ${variants.join(', ')}.`);
    contract = withProjectFields(await loadConfigurationContract(repository.id, root), projectContract, { owns: projectRun?.declared });
    if (contract.status === 'AUDIT_CANDIDATE' && !runProfile) {
      // No run profile because the chosen code could not be read is not a missing "start" script.
      return pending(evidence.commitSha ? `Este app não tem o script "start" no package.json. Configure o projeto no ${PROJECT_CONTRACT_FILE}.` : branchPending('a configuração'));
    }
    const fields = requiredFields(contract, { ...selection, manifest: repository.manifest });
    evidence.contractDigest = createHash('sha256').update(JSON.stringify(contract)).digest('hex');
    const configuration = await resolveConfiguration({
      manifest: repository.manifest, contract, selection, secretBridge, env, root,
    });
    const values = Object.fromEntries(fields.filter(field => Object.hasOwn(configuration.values, field.key))
      .map(field => [field.key, configuration.values[field.key]]));
    const key = await getPlanDigestKey(root);
    evidence.configDigest = computeConfigDigest(contract, fields, values, runProfile, key);
    evidence.configParts = configDigestParts(contract, fields, values, runProfile, key);
    // A variable the person did not fill in here is not sent: the project's own definition (scripts, its .env, gradle.properties) stands, so nothing is missing.
    return { status: 'ok', quiet: true, message: 'Configuração do ambiente pronta.' };
  });

  /** The Web run of this environment, which Live Reload on a device serves. */
  const liveWebProfile = () => {
    const web = resolveProjectRun(projectContract, { environment: selection.stage, variant: selection.variant, platform: 'web' }, { scripts: JSON.parse(selectedPackageText)?.scripts ?? {} });
    return { web, profile: resolveRunProfile(repository, { platform: 'web', stage: selection.stage, variant: selection.variant }, web.profile, selectedPackageText, { contract: Boolean(projectContract) }) };
  };

  await check('stage', async () => {
    if (!repository) return pending('Escolha um projeto para conferir o ambiente.');
    if (!evidence.commitSha) return pending(branchPending('o ambiente'));
    if (!Object.hasOwn(repository.manifest.stages, selection.stage)) return issue('STAGE_UNSUPPORTED', 'Este ambiente não existe no projeto. Escolha outro ambiente.');
    if (!runProfile) return { status: 'ok', quiet: true, message: 'Ambiente configurado.' };
    if (!evidence.commitSha) return pending(branchPending('o comando do ambiente'));
    if (runProfile.command) return { status: 'ok', message: `Comando: ${runProfile.command.join(' ')}.` };
    // Live Reload on a device serves the Web app: it needs the same Web command the Start will run.
    if (served) {
      const { web, profile } = liveWebProfile();
      if (!profile?.command || web.missing.length) {
        return issue('LIVE_RELOAD_PROFILE_REQUIRED', selection.sourceMode === 'local'
          ? `Sem o servidor web configurado para este ambiente, o app é instalado empacotado, sem Live Reload: alterações no código só chegam ao aparelho com uma nova sessão. Para ter Live Reload, configure a Web deste ambiente no ${PROJECT_CONTRACT_FILE}.`
          : `Sem o servidor web configurado para este ambiente, o app abre completo no aparelho e o Runner só o observa. Para testar a branch pelo Runner, configure a Web deste ambiente no ${PROJECT_CONTRACT_FILE}.`, 'warn');
      }
    }
    const prep = runProfile.steps?.length ? runProfile.steps.map(argv => argv.join(' ')).join(' → ') : 'build do projeto + cap copy';
    return { status: 'ok', message: `Build: ${prep}, depois ${selection.platform === 'android' ? 'Gradle' : 'Xcode'}.` };
  });
  await check('workspace', async () => {
    if (!repository || !evidence.commitSha || !evidence.nodeVersion || !evidence.registry ||
      !Object.hasOwn(repository.manifest.stages, selection.stage)) {
      return pending('As dependências são conferidas depois do código, do Node e do ambiente.');
    }
    if (!runProfile && selection.platform === 'web' && (repository.manifest.kind !== 'mfe' || repository.manifest.adapterId !== 'angular-mfe-web' ||
      selection.platform !== 'web')) {
      return pending('Snapshot de dependências verificado apenas para MFE web.');
    }
    const install = await installFor(repository, evidence.commitSha, projectContract, sourceRoot);
    // Desenvolver installs as the person's machine does: a package outside the project is read from their own folder.
    const localPackages = selection.sourceMode === 'local' ? { from: path.join(sourceRoot, repository.manifest.packageRoot ?? '.') } : undefined;
    const identity = { runner: evidence.runnerSourceHash, sha: evidence.commitSha, packageRoot: repository.manifest.packageRoot ?? '.',
      node: evidence.nodeVersion, registry: evidence.registry };
    const fingerprint = await withDependencyKeyCache(root, identity, async () => {
      const parent = await ownedPath(root, 'preflight');
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const temporary = await mkdtemp(path.join(parent, 'snapshot-'));
      try {
        const workspace = path.join(temporary, 'workspace');
        const staged = await stageSource({ root: sourceRoot, sha: evidence.commitSha, destination: workspace });
        requireCondition(staged?.sha === evidence.commitSha && staged.destination === workspace, 'PREFLIGHT_STALE');
        const packageWorkspace = repository.manifest.packageRoot && repository.manifest.packageRoot !== '.'
          ? await ownedPath(workspace, repository.manifest.packageRoot, { existing: true }) : workspace;
        return await fingerprintDependencies(packageWorkspace, evidence.nodeVersion, evidence.registry, install, undefined, localPackages);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    });
    if (!/^[a-f0-9]{64}$/.test(fingerprint?.key)) {
      return issue('PREFLIGHT_STALE', 'Não foi possível conferir as dependências. Verifique de novo.');
    }
    evidence.dependencyKey = fingerprint.key;
    evidence.lockfileAbsent = fingerprint.lockfileAbsent;
    const cached = await dependenciesCached(fingerprint.key, root);
    if (registryCheck && cached) {
      const registryItem = items.find(item => item.id === 'registry');
      Object.assign(registryItem, { status: 'ok', message: `As dependências deste commit já estão baixadas: o Runner não precisa acessar ${npmHost} para rodar.` });
      registryCheck = undefined;
    } else if (registryCheck) {
      const checkRegistry = registryCheck;
      registryCheck = undefined;
      const started = performance.now();
      try { Object.assign(items.find(item => item.id === 'registry'), await checkRegistry({ dependenciesStored: false })); }
      catch (error) { Object.assign(items.find(item => item.id === 'registry'), diagnostic('registry', error)); }
      finally { timings.registry += Math.round(performance.now() - started); }
    }
    if (evidence.registryUnavailable) return pending(`As dependências deste commit são conferidas quando ${npmHost} responder.`);
    // Computing the key proves input provenance; Start installs and re-checks it.
    return { status: 'ok', message: 'Dependências conferidas. A instalação acontece ao iniciar; na primeira vez pode levar alguns minutos.' };
  });

  if (registryCheck) {
    const started = performance.now();
    try { Object.assign(items.find(item => item.id === 'registry'), await registryCheck()); }
    catch (error) { Object.assign(items.find(item => item.id === 'registry'), diagnostic('registry', error)); }
    finally { timings.registry += Math.round(performance.now() - started); }
  }

  await check('remote', async () => {
    if (!repository || !evidence.commitSha) return pending('Outro projeto conferido depois das dependências.');
    // A project contract owns how it uses a linked address: the Runner only hands it over (AD-15).
    if (selection.links && selection.platform !== 'web' && install) {
      return issue('INSTALL_LINKS_UNSUPPORTED', errorMessages.INSTALL_LINKS_UNSUPPORTED);
    }
    if (!selection.links) return { status: 'ok', quiet: true, message: 'Usa o endereço padrão do app para os outros projetos.' };
    let linked;
    try { linked = await resolveLinks(root, projectContract, selection.links, repository.id); }
    catch (error) {
      if (error?.code === 'LINKED_PROVIDER_FAILED') return issue('LINKED_PROVIDER_FAILED', `${error.details.provider}: ${error.details.reason}`);
      if (error?.code === 'REMOTE_LINK_DUPLICATE') return issue('REMOTE_LINK_DUPLICATE', 'Dois projetos ligados atendem o mesmo item de requires: deixe só um para cada.');
      if (error?.code === 'REMOTE_LINK_PROVIDER_ENVIRONMENT') return issue('REMOTE_LINK_PROVIDER_ENVIRONMENT', `${error.details.provider} tem mais de um ambiente Web ou nenhum: deixe só um no arquivo do projeto para o Runner saber qual iniciar.`);
      if (error?.code === 'REMOTE_LINK_UNVERIFIED' && error.details?.reason) return issue('REMOTE_LINK_UNVERIFIED', `${error.details.provider ? `${error.details.provider}: ` : ''}${error.details.reason} Escolha outra versão ou desligue Do seu código.`);
      return issue('REMOTE_LINK_UNVERIFIED', errorMessages.REMOTE_LINK_UNVERIFIED);
    }
    const lines = [], starting = [];
    for (const { repository: provider, version, running, web } of linked) {
      const name = provider.manifest.displayName;
      const chosen = versionText(version, (await readHead(forSourceMode(provider, 'local').checkoutPath).catch(() => ({}))).branch);
      if (running) { lines.push(`${name}: ${chosen}, já em execução`); continue; }
      lines.push(`${name}: ${chosen}, inicia com a sessão`);
      starting.push({ provider, web, version, name });
    }
    // A provider that has to start is planned like any session of its own: its first blocker is the answer.
    const reports = await Promise.all(starting.map(({ provider, web, version }) => planSession({ repositoryId: provider.id, stage: web.environment, platform: 'web', variant: web.variant,
      sourceMode: version.sourceMode, ...(version.ref ? { ref: version.ref } : {}) }, options)));
    for (const [index, report] of reports.entries()) {
      if (report.status === 'READY') continue;
      const blocker = report.items.find(item => item.status === 'blocked') ?? report.items.find(item => item.status === 'pending');
      const { name, provider } = starting[index];
      // Another version of the same project holds the fixed port: say whose it is and how to run both.
      const other = blocker?.code === 'PORT_IN_USE' && linked.find(item => item.repository.id === provider.id)?.live[0];
      if (other) {
        const there = versionText(versionOf(other), other.commit?.branch);
        return { ...issue('PORT_IN_USE', `O ${name} usa a porta ${/\d+/.exec(blocker.message)?.[0]} fixa, e ela está em uso pela sessão em ${there}. Só uma versão dele roda por vez.`),
          action: { kind: 'stop-session', sessionId: other.id, label: 'Parar a outra e usar esta', project: name, users: other.users } };
      }
      return { ...issue(blocker?.code ?? 'LINKED_PROVIDER_NOT_READY', `${name} não pode iniciar: ${blocker?.message ?? 'a verificação dele não terminou.'}`), ...(blocker?.action ? { action: blocker.action } : {}) };
    }
    return { status: 'ok', message: `O app recebe o endereço de cada projeto ligado. ${lines.join('; ')}.` };
  });

  await check('platform', async () => {
    if (!repository) return pending('Escolha um projeto para conferir a plataforma.');
    // Without the chosen code there is no .mobile-runner.json: checking the registration instead would report false problems.
    if (!evidence.commitSha) return pending(branchPending('a plataforma'));
    if (!contract) return pending('A plataforma é conferida depois da configuração.');
    requiredFields(contract, { ...selection, manifest: repository.manifest });
    if (selection.platform === 'ios' && platform !== 'darwin') {
      return issue('PLATFORM_UNSUPPORTED', 'iOS requer macOS.');
    }
    const choice = nativeChoice(selection.platform, selection.stage, { flavors: (nativeFacts?.android?.flavors ?? []).map(flavor => flavor.name),
      schemes: nativeFacts?.ios?.schemes ?? [], chosen: selection.platform === 'android' ? runProfile?.flavor : runProfile?.scheme,
      mapped: repository.manifest.platforms?.android?.flavorByStage?.[selection.stage] });
    if (choice?.needed) return issue(choice.kind === 'flavor' ? 'ANDROID_FLAVOR_REQUIRED' : 'IOS_SCHEME_REQUIRED',
      `Escolha a variante do ambiente "${selection.stage}": ${choice.options.join(', ')}.`);
    if (selection.platform !== 'web') {
      // The shortcuts macOS keeps at /usr/bin/java and /usr/bin/xcodebuild exist without the tool: it is asked, as the doctor does.
      const missingTool = tool => ({ ...issue('TOOLCHAIN_MISSING', `${missingTools[tool].name} não encontrado.`), ...(missingTools[tool].installId ? { action: { kind: 'install-tool', installId: missingTools[tool].installId, label: `Instalar ${missingTools[tool].name}` } } : {}) });
      // A Java that is slow to answer is a warning on the final result: every other check (project, devices, images, LAN) still runs.
      let slowJava = false;
      const withSlowJava = result => slowJava && result.status !== 'blocked' ? { ...result, status: 'warn', code: result.code ?? 'JAVA_SLOW', message: `${result.message} ${errorMessages.JAVA_SLOW}` } : result;
      if (selection.platform === 'android') { const java = await toolProbes.java(); if (java && 'slow' in java && java.slow) slowJava = true; else if (!java) return missingTool('java'); }
      else {
        const xcode = await toolProbes.xcode();
        if (!xcode.ok) return issue(XCODE_PROBLEMS[xcode.reason], errorMessages[XCODE_PROBLEMS[xcode.reason]]);
        try { await resolveBinary('pod', { extraDirs: toolSearchDirs() }); } catch { return missingTool('pod'); }
      }
      // android/ is often gitignored: only the project's own scripts (cap add android, a generator script) can create it.
      if (selection.platform === 'android' && !projectRun?.declared) {
        const gradlew = await readRevisionFile(sourceRoot, gitSource.sha, path.posix.join(repository.manifest.packageRoot ?? '.', 'android/gradlew'), true).catch(() => null);
        if (gradlew === null) return issue('NATIVE_PROJECT_MISSING', `Esta versão do código não tem o projeto Android e o ${PROJECT_CONTRACT_FILE} não configura um script que o gere. Configure o Android no ${PROJECT_CONTRACT_FILE}.`);
      }
      let targets;
      try { targets = await deviceList(selection.platform); }
      catch { return selection.platform === 'android'
        ? { ...issue('TOOLCHAIN_MISSING', 'O Android SDK não foi encontrado.'), action: { kind: 'install-tool', installId: 'android-sdk', label: 'Instalar Android SDK' } }
        : { ...issue('TOOLCHAIN_MISSING', 'Os simuladores do iPhone não estão disponíveis.'), action: { kind: 'install-tool', installId: 'ios-simulator-runtime', label: 'Instalar simulador do iPhone' } }; }
      const picked = findTarget(targets, selection.device);
      if (selection.device && !picked) return issue('DEVICE_UNREACHABLE', 'O aparelho escolhido não está mais disponível. Escolha outro.');
      if (!targets.length && served) return issue('DEVICE_UNREACHABLE', `Nenhum aparelho disponível. ${selection.platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte o aparelho'}: o app busca as telas no Runner e precisa saber de qual aparelho.`);
      if (!targets.length) return withSlowJava({ status: 'warn', message: 'Nenhum emulador ou simulador disponível: o app será gerado, sem abrir.' });
      if (picked && NOT_READY_ISSUES[picked.state]) return notReady(NOT_READY_ISSUES[picked.state]);
      if (UNREACHABLE_STATES.includes(picked?.state)) return issue('DEVICE_UNREACHABLE', errorMessages.DEVICE_UNREACHABLE);
      const usable = usableTargets(targets);
      const blocked = targets.find(target => NOT_READY_ISSUES[target.state]);
      if (usable.length === 0) return blocked ? notReady(NOT_READY_ISSUES[blocked.state])
        : targets.some(target => UNREACHABLE_STATES.includes(target.state)) ? issue('DEVICE_UNREACHABLE', errorMessages.DEVICE_UNREACHABLE) : issue('AVD_IMAGE_MISSING', errorMessages.AVD_IMAGE_MISSING);
      if (picked?.state === 'IMAGE_MISSING') return issue('AVD_IMAGE_MISSING', errorMessages.AVD_IMAGE_MISSING);
      // The rule Start applies (devices.chooseTarget): with no choice, never a phone.
      const chosen = chooseTarget(targets, selection.device);
      if (!chosen) return issue('DEVICE_UNREACHABLE', 'Só há aparelho físico conectado, e ele só é usado quando você o escolhe. Escolha-o na lista ou ligue um emulador ou simulador.');
      chosenDevice = chosen;
      // Only a running device can say which profile receives the app; a bootable one is checked at Start.
      let profile = '';
      if (selection.platform === 'android' && chosen.state === 'ATTACHED') {
        try { const found = await androidProfile(chosen.id, selection.androidUser); profile = found ? ` — ${found.label}` : ''; }
        catch (error) { return issue(error.code ?? 'DEVICE_UNREACHABLE', androidProfileProblems[error.code] ?? 'Não foi possível ler os perfis do aparelho.'); }
      }
      const where = `Instala e abre em ${chosen.name}${profile}${chosen.state === 'BOOTABLE' ? ' (será ligado)' : ''}.`;
      // The iPhone's app goes through the tunnel of the Runner's agent (cable or Wi-Fi, no connection into this computer): a LAN that a VPN captures is only said, not a warning.
      const lan = reachesMacOverLan({ ...selection, install }, chosen) ? await deviceHost() : null;
      if (lan?.kind === 'none' && !lan.inconclusive) return withSlowJava({ status: 'ok', message: `${where} ${lan.iface ? 'A VPN deste computador coloca a rede local no túnel dela' : 'Este computador não está numa rede local'}: o app vai pelo túnel do agente do iPhone.` });
      return withSlowJava({ status: 'ok', message: where });
    }
    return { status: 'ok', quiet: true, message: 'Roda no navegador.' };
  });

  await check('disk', async () => {
    let space = await diskStat(root);
    let free = space.bavail * space.bsize;
    if (!Number.isSafeInteger(free)) return pending('Não foi possível medir o espaço em disco.');
    const nativeMinimum = NATIVE_BUILD_MIN_GIB[selection.platform];
    let freedText = '';
    // Below what a native build usually needs, the Runner first frees what it can rebuild (the same safe prune as "Liberar espaço").
    if (nativeMinimum && free < nativeMinimum * GIB) {
      const pruned = await pruneSafe({ root, groups: ['sessions', 'artifacts'] }).catch(() => null);
      if (pruned?.bytesFreed > 0) { space = await diskStat(root); free = space.bavail * space.bsize; freedText = ` Liberei ${gibText(pruned.bytesFreed)} GB de cópias e apps antigos do Runner.`; }
    }
    return diskVerdict(free, { nativeMinimumGib: nativeMinimum, build: selection.platform === 'ios' ? 'iOS' : 'Android', freedText });
  });

  await check('port', async () => {
    if (!repository) return pending('Escolha um projeto para conferir a porta.');
    if (!evidence.commitSha) return pending(branchPending('a porta'));
    // A native app in Live Reload loads the Web server of its environment: it needs the same port the Start will take.
    const serverProfile = selection.platform === 'web' ? runProfile : served && selectedPackageText ? liveWebProfile().profile : null;
    if (selection.platform !== 'web' && !hasFixedPort(serverProfile?.command)) return { status: 'ok', quiet: true, message: 'Não precisa de porta local.' };
    const first = serverProfile?.port ?? repository.manifest.devServer?.port;
    if (!Number.isInteger(first) || first < 1 || first > 65535) return issue('MANIFEST_INVALID', 'A porta padrão do projeto é inválida.');
    if (hasFixedPort(serverProfile?.command)) {
      if (!(await portProbe(first))) {
        const { message, action } = await portConflict(root, first);
        return { ...issue('PORT_IN_USE', message), ...(action ? { action } : {}) };
      }
      if (selection.platform === 'web') {
        evidence.portObserved = first;
        if (evidence.pipeline) showPipeline(argumentVariables(first));
      }
      return { status: 'ok', observedPort: first, reserved: false, message: `Porta ${first} livre.` };
    }
    // Bound the search. The later Start must still atomically own its port.
    const last = Math.min(65535, first + 20);
    for (let port = first; port <= last; port++) {
      if (await portProbe(port)) {
        evidence.portObserved = port;
        if (evidence.pipeline) showPipeline(argumentVariables(port));
        if (port !== first) return { ...issue('PORT_IN_USE', `A porta ${first} está ocupada; a sessão usará a ${port}.`, 'warn'), observedPort: port, reserved: false };
        return { status: 'ok', observedPort: port, reserved: false, message: `Porta ${port} livre.` };
      }
    }
    return issue('PORT_IN_USE', `As portas ${first} a ${last} estão ocupadas. Pare as sessões ou programas que as usam e tente de novo.`);
  });

  // The free space in the disk's message moves with every file written: the fingerprint names the diagnostic, not the figure.
  const stable = items.map(item => item.id === 'disk' ? { id: item.id, status: item.status, code: item.code } : item);
  const preflightFingerprint = createHash('sha256').update(JSON.stringify({ evidence, items: stable })).digest('hex');
  /** What the screens show beside the branch; it is not evidence, so it is not part of the digest. */
  const shownVersion = await shownVersionOf(sourceRoot, gitSource, repository?.manifest?.packageRoot);
  const proven = {
    ...(evidence.commitSha ? { commitSha: evidence.commitSha } : {}),
    ...(evidence.dependencyKey ? { dependencyKey: evidence.dependencyKey } : {}),
    ...(evidence.configDigest ? { configDigest: evidence.configDigest, ...(evidence.configParts ? { configParts: evidence.configParts } : {}) } : {}),
    ...(evidence.sourceGraph ? { sourceGraph: evidence.sourceGraph, runnerSourceHash: evidence.runnerSourceHash } : {}),
  };
  const described = items.map(item => ({ ...item, what: whatOf(item.id, npmHost) }));
  // Not evidence, so not part of the digest: the screens and the agent open this session instead of starting a second one.
  const running = (await findIdenticalSession(root, input, { commitSha: evidence.commitSha, deviceList: async () => chosenDevice ? [chosenDevice] : deviceList(selection.platform) }).catch(() => null)) ?? null;
  // Only a report whose every check is ok/warn and whose proofs exist may authorize Start.
  const ready = items.every(item => ['ok', 'warn'].includes(item.status)) &&
    proven.commitSha && proven.dependencyKey && proven.configDigest;
  if (!ready) shownPlans.delete(shownKey);
  if (!ready) return { status: items.some(item => item.status === 'blocked') ? 'BLOCKED' : 'INCOMPLETE',
    items: described, planDigest: null, evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
  const report = { status: 'READY', items: described, planDigest: computeSessionPlanDigest(input, proven), evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
  shownPlans.set(shownKey, { at: Date.now(), report });
  if (shownPlans.size > 20) shownPlans.delete(shownPlans.keys().next().value);
  return report;
}
