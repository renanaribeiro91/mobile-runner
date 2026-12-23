import path from 'node:path';
import { errorMessages } from '../../../../shared/domain/error-messages.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors.mjs';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { sessionLogStore } from '../../../observation/infrastructure/logs/shared-log-stores.mjs';
import { forSourceMode } from '../../../projects/application/catalog.mjs';
import { parseProjectContract, withContractEnvironments, withContractNode, withContractPlatforms, withProjectFields } from '../../../projects/application/project-contract.mjs';
import { readContractText, readPackageText, readRevisionFile } from '../../../projects/application/revision-files.mjs';
import { resolveProjectRun } from '../../../projects/domain/project-run.mjs';
import { appVersionOf } from '../../../projects/domain/version-label.mjs';
import { resolveCliSecrets } from '../../../settings/infrastructure/secrets.mjs';
import { getSettings } from '../../../settings/infrastructure/settings.mjs';
import { dependenciesCached } from '../../../source/infrastructure/deps-cache.mjs';
import { findCommit } from '../../../source/infrastructure/git-sources.mjs';
import { projectRegistryConfig, tokenKeyFor, vaultTokenApplies } from '../../../source/infrastructure/registry.mjs';
import { caFile } from '../../../toolchain/infrastructure/corporate-ca.mjs';
import { failureHints, failureMessage } from '../../domain/failure-message.mjs';
import { computeSessionPlanDigest } from '../../domain/plan-digest.mjs';
import { runnerVariables } from '../../domain/runner-variables.mjs';
import { STOPPED_BY_YOU } from '../../domain/stop-reason.constants.mjs';
import { installFor } from '../plan/revision-facts.mjs';
import { resolveLinks } from '../project-links.mjs';
import { stateLinks } from './linked-projects.mjs';
import { digest } from './session-proof.mjs';

/** A start from the approved plan to the app running, or to the cause of the failure. */
export function createSessionRun({ bootDeviceEarly, catalog, closeRoutes, configurationResolver, contractLoader, endPhase, env, failOnExit, finalizeStop, fingerprintDependencies, inspectSource, installDependencies, launchDevServer, linkProviders, materializer, nodeInstaller, npmrcReader, persistExtra, phase, registryResolver, release, removeInstalledApp, root, runNative, runProfileResolver, runtimeResolver, secretBridge, sessions, setState, settleDeviceBoot, stageSource, startSourceSync, stepToolCause, stop }) {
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

  return { run };
}
