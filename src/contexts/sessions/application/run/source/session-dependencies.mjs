import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { withContractNode } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { resolveCliSecrets } from '../../../../settings/infrastructure/secrets/cli-secrets.mjs';
import { getSettings } from '../../../../settings/infrastructure/preferences/settings.mjs';
import { dependenciesCached } from '../../../../source/infrastructure/dependencies/cache/deps-cache.mjs';
import { projectRegistryConfig, tokenKeyFor, vaultTokenApplies } from '../../../../source/infrastructure/dependencies/registry/registry.mjs';
import { caFile } from '../../../../toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import { installFor } from '../../plan/code/revision-facts.mjs';
import { NODE_VERSION } from './session-dependencies.constants.mjs';

/** The Node and the dependencies a start runs with. */
export function createSessionDependencies({ env, fingerprintDependencies, installDependencies, nodeInstaller, npmrcReader, phase, registryResolver, root, runtimeResolver, secretBridge }) {
  /** The Node the project declares is the Runner's to provide (data folder, no admin): a missing one is installed here, not asked of the person. */
  async function prepareNode(entry, workspace, { repository, projectContract }) {
    const manifest = withContractNode(repository.manifest, projectContract), runtimeDir = path.join(root, 'runtimes');
    const resolve = () => runtimeResolver(workspace, manifest, { runtimeDir, env });
    try { return await resolve(); }
    catch (error) {
      const version = error?.code === 'NODE_RUNTIME_MISSING' ? error.details?.version : undefined;
      if (typeof version !== 'string' || !NODE_VERSION.test(version)) throw error;
      await phase(entry, 'PHASE_NODE_INSTALL', `Instalando o Node ${version} que o projeto usa.`);
      await nodeInstaller(version, { runtimeDir, env, signal: entry.controller.signal });
      return resolve();
    }
  }

  async function registryAccess(settings, { sourceRoot, packageRoot }, commitSha) {
    const npmrc = await npmrcReader({ env });
    const project = projectRegistryConfig(await readRevisionFile(sourceRoot, commitSha, path.posix.join(packageRoot, '.npmrc'), true));
    const registry = registryResolver({ npmrc, env, project, configured: settings.registryUrl });
    const kept = vaultTokenApplies(registry) ? (await resolveCliSecrets('registry/default', ['TOKEN'], { env, root })).TOKEN ?? await secretBridge?.get('registry/default', 'TOKEN') : undefined;
    return { registry, scopes: project.scopes, token: kept ?? npmrc[tokenKeyFor(registry)] };
  }

  /** Installs what the approved plan counted on; gives its key. */
  async function prepareDependencies(entry, intent, proof, project, { workspace, node }) {
    const settings = await getSettings(root);
    const { registry, scopes, token } = await registryAccess(settings, project, proof.commitSha);
    const install = await installFor(project.repository, proof.commitSha, project.projectContract, project.sourceRoot);
    const localPackages = intent.sourceMode === 'local' ? { from: path.join(project.sourceRoot, project.packageRoot) } : undefined;
    const fingerprint = await fingerprintDependencies(workspace, node.version, registry, install, undefined, localPackages);
    requireCondition(fingerprint.key === proof.dependencyKey, 'PREFLIGHT_STALE');
    entry.controller.signal.throwIfAborted();
    const reused = await dependenciesCached(proof.dependencyKey, root).catch(() => false);
    await phase(entry, 'PHASE_DEPENDENCIES', reused ? `Dependências com Node ${node.version} já estavam guardadas: nada a instalar.`
      : `Preparando dependências com Node ${node.version} (a primeira vez pode levar vários minutos; depois as dependências já estão guardadas).`);
    const { key } = await installDependencies(workspace, node, registry, { install, localPackages,
      // Native builds write into node_modules (Gradle outputs, plugin hooks): a private APFS clone, never the shared cache.
      mode: project.native ? 'native' : 'web', root, token, scopes, corporateCaFile: await caFile(root), allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation, signal: entry.controller.signal });
    requireCondition(key === proof.dependencyKey, 'PREFLIGHT_STALE');
    return key;
  }

  return { prepareNode, prepareDependencies };
}
