import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { withContractPlatforms, withProjectFields } from '../../../../../projects/application/contract/reading/contract-fields.mjs';
import { computeSessionPlanDigest } from '../../../../domain/plan/plan-digest.mjs';
import { runnerVariables } from '../../../../domain/run/runner-variables.mjs';
import { resolveLinks } from '../../../links/project-links.mjs';
import { createSessionDependencies } from '../../source/session-dependencies.mjs';
import { createSessionFailure } from '../end/session-failure.mjs';
import { createSessionSource } from '../../source/session-source.mjs';
import { createWebLaunch } from '../../web/web-launch.mjs';
import { MAX_NAMES_SHOWN } from './session-run.constants.mjs';
import { DIGEST } from '../../../../../../shared/domain/values/state/digests.constants.mjs';

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A start from the approved plan to the app running, or to the cause of the failure. */
export function createSessionRun(services) {
  const { bootDeviceEarly, configurationResolver, contractLoader, endPhase, env, linkProviders, materializer, phase, root, runNative, secretBridge } = services;
  const { readProject, copyCode } = createSessionSource(services);
  const { prepareNode, prepareDependencies } = createSessionDependencies(services);
  const launchWeb = createWebLaunch(services);
  const endFailedStart = createSessionFailure(services);

  /** The linked projects need only the contract: they start beside this app's copy, dependencies and variables, and the app waits for them where it uses them. */
  function startLinks(entry, intent, projectContract) {
    const linking = { ready: false, done: resolveLinks(root, projectContract, intent.links ?? [], intent.repositoryId).then(async providers => { entry.providers = providers; return linkProviders(entry, providers); }) };
    linking.done.then(() => { linking.ready = true; }, () => {});
    return linking;
  }

  async function waitLinks(entry, intent, linking) {
    if (!linking.ready && intent.links?.length) {
      const names = (entry.providers ?? []).map(provider => provider.repository.manifest.displayName);
      await phase(entry, 'PHASE_LINKED_WAIT', names.length === 1 ? `Aguardando o projeto ligado ${names[0]} ficar pronto.`
        : `Aguardando os projetos ligados${names.length ? ` ${names.join(', ')}` : ''} ficarem prontos.`);
    }
    await linking.done;
  }

  async function prepareVariables(entry, intent, proof, { repository, projectContract, projectRun, runProfile }, { workspace, node }) {
    await phase(entry, 'PHASE_CONFIG', runProfile ? 'Preparando as variáveis do ambiente para os scripts do projeto.' : 'Aplicando a configuração do ambiente.');
    const materialized = await materializer({ workspace, node, manifest: withContractPlatforms(repository.manifest, projectContract), intent, root, env, secretBridge,
      contractLoader: async id => withProjectFields(await contractLoader(id), projectContract, { owns: projectRun.declared }), configurationResolver,
      signal: entry.controller.signal, runProfile, expectedConfigDigest: proof.configDigest, expectedConfigParts: proof.configParts });
    requireCondition(materialized && DIGEST.test(materialized.configDigest) && materialized.configDigest === proof.configDigest && isRecord(materialized.env), 'PREFLIGHT_STALE');
    const { applied = [] } = materialized;
    if (applied.length) await phase(entry, 'VARIABLES_APPLIED', `${applied.length} ${applied.length === 1 ? 'variável do ambiente aplicada' : 'variáveis do ambiente aplicadas'} pelo Runner.\n${applied.slice(0, MAX_NAMES_SHOWN).join(', ')}`);
    await endPhase(entry);
    return materialized;
  }

  async function start(entry, intent, proof) {
    const { signal } = entry.controller;
    signal.throwIfAborted();
    const project = await readProject(entry, intent, proof);
    signal.throwIfAborted();
    const linking = startLinks(entry, intent, project.projectContract);
    if (project.native) bootDeviceEarly(entry, intent);
    const workspace = await copyCode(entry, intent, proof, project);
    signal.throwIfAborted();
    const node = await prepareNode(entry, workspace, project);
    const dependencyKey = await prepareDependencies(entry, intent, proof, project, { workspace, node });
    signal.throwIfAborted();
    const { configDigest, env: variables } = await prepareVariables(entry, intent, proof, project, { workspace, node });
    // The plan is rechecked from what this start itself read (commit, dependencies, variables): the same proof, with no second trip to git, the network or the devices.
    requireCondition(computeSessionPlanDigest(intent, { ...proof, commitSha: project.source.sha, dependencyKey, configDigest }) === entry.state.planDigest, 'PREFLIGHT_STALE');
    signal.throwIfAborted();
    await waitLinks(entry, intent, linking);
    signal.throwIfAborted();
    const context = { workspace, node, source: project.source, repository: project.repository, projectContract: project.projectContract,
      env: { ...variables, ...runnerVariables(intent, entry.id, proof.commitSha) } };
    return project.native ? runNative(entry, intent, { ...context, runProfile: project.runProfile }) : launchWeb(entry, intent, project.runProfile, context);
  }

  async function run(entry, intent, proof) {
    try { return await start(entry, intent, proof); }
    catch (error) {
      await endFailedStart(entry, error);
      throw error;
    }
  }

  return { run };
}
