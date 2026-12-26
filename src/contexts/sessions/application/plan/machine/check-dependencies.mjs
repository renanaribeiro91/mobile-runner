import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { resolveCliSecrets } from '../../../../settings/infrastructure/secrets/cli-secrets.mjs';
import { getSettings } from '../../../../settings/infrastructure/preferences/settings.mjs';
import { withDependencyKeyCache } from '../../../../source/infrastructure/dependencies/key/dependency-key-cache.mjs';
import { dependenciesCached } from '../../../../source/infrastructure/dependencies/cache/deps-cache.mjs';
import { projectRegistryConfig, readUserNpmrc, resolveRegistryUrl, tokenKeyFor, vaultTokenApplies } from '../../../../source/infrastructure/dependencies/registry/registry.mjs';
import { gitBlobFact } from '../../../../source/infrastructure/evidence/source-evidence.mjs';
import { registryFailure } from '../../../../toolchain/domain/check-copy.mjs';
import { caFile } from '../../../../toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import { diagnostic, issue, pending } from '../report/plan-report.mjs';
import { installFor } from '../code/revision-facts.mjs';
import { DIGEST } from '../../../../../shared/domain/values/state/digests.constants.mjs';

export async function checkRegistry(plan) {
  if (!plan.repository) return pending('Escolha um projeto para conferir o acesso aos pacotes npm.');
  const npmrc = await readUserNpmrc({ env: plan.env });
  const npmrcPath = path.posix.join(plan.repository.manifest.packageRoot ?? '.', '.npmrc');
  const projectNpmrc = plan.evidence.commitSha ? await readRevisionFile(plan.sourceRoot, plan.evidence.commitSha, npmrcPath, true) : null;
  if (projectNpmrc !== null && plan.evidence.sourceGraph) plan.evidence.sourceGraph.facts.push(gitBlobFact(projectNpmrc, plan.evidence.commitSha, npmrcPath, 'registry'));
  let project;
  try { project = plan.evidence.commitSha ? projectRegistryConfig(projectNpmrc) : { scopes: {} }; }
  catch { return issue('CONFIG_INVALID', 'O .npmrc do projeto declara um registro npm inválido. Use um endereço https:// sem usuário e senha.'); }
  let registry;
  try { registry = resolveRegistryUrl({ npmrc, env: plan.env, project, configured: (await getSettings(plan.root)).registryUrl }); }
  catch { return issue('CONFIG_INVALID', 'O endereço do registro npm é inválido (use https://).'); }
  // Only the endpoint is hashed, never npmrc, token or credentials.
  plan.evidence.registry = registry;
  plan.npmHost = new URL(registry).host;
  const settings = await getSettings(plan.root);
  const vaultToken = vaultTokenApplies(registry) ? (await resolveCliSecrets('registry/default', ['TOKEN'], { env: plan.env, root: plan.root })).TOKEN
    ?? (plan.secretBridge ? await plan.secretBridge.get('registry/default', 'TOKEN') : undefined) : undefined;
  const token = vaultToken ?? npmrc[tokenKeyFor(registry)];
  plan.evidence.registryCredentialPresent = typeof token === 'string' && token.length > 0;
  if (!plan.nodeRuntime?.nodePath || !plan.nodeRuntime?.npmCliPath) return { status: 'warn', waiting: true, message: 'O acesso ao registro npm será conferido depois que o Node for instalado.' };
  const trusted = await caFile(plan.root);
  const pingEnv = trusted ? { ...plan.env, NODE_EXTRA_CA_CERTS: trusted, npm_config_cafile: trusted } : plan.env;
  const ping = () => plan.registryPing({ registryUrl: registry, node: plan.nodeRuntime, token, npmrc, env: pingEnv, root: plan.root,
    allowRegistryTlsRelaxation: settings.allowRegistryTlsRelaxation });
  plan.registryCheck = async ({ dependenciesStored } = {}) => {
  let result = await ping();
  // One retry: a single slow answer on a corporate network should not block the plan.
  if (result.status !== 'ok' && result.code !== 'REGISTRY_AUTH_MISSING') result = await ping();
  if (result.status === 'ok') return { status: 'ok', message: `${plan.npmHost} respondeu.` };
  if (result.code === 'PROBE_UNAVAILABLE') return { status: 'warn', message: `Não foi possível conferir ${plan.npmHost} agora. O Runner tenta baixar mesmo assim.` };
  const refused = result.code === 'REGISTRY_AUTH_MISSING';
  plan.evidence.registryUnavailable = refused ? 'REGISTRY_AUTH_MISSING' : 'REGISTRY_UNREACHABLE';
  if (refused) return { status: 'blocked', code: 'REGISTRY_AUTH_MISSING', message: `${plan.npmHost} recusou o acesso. Informe o token em Ajustes.` };
  // The stored dependencies are known only after the key is computed: until then the item can only say the registry is silent.
  return dependenciesStored === false
    ? issue('REGISTRY_UNREACHABLE', `${registryFailure(plan.npmHost, result).message} As dependências deste commit ainda não foram baixadas.`)
    : issue('REGISTRY_UNREACHABLE', registryFailure(plan.npmHost, result).message, 'warn');
  };
  return { status: 'warn', message: 'Aguardando a conferência das dependências para testar o acesso ao registro npm.' };
}

export async function checkWorkspace(plan) {
  if (!plan.repository || !plan.evidence.commitSha || !plan.evidence.nodeVersion || !plan.evidence.registry ||
    !Object.hasOwn(plan.repository.manifest.stages, plan.selection.stage)) {
    return pending('As dependências são conferidas depois do código, do Node e do ambiente.');
  }
  if (!plan.runProfile && plan.selection.platform === 'web' && (plan.repository.manifest.kind !== 'mfe' || plan.repository.manifest.adapterId !== 'angular-mfe-web' ||
    plan.selection.platform !== 'web')) {
    return pending('Snapshot de dependências verificado apenas para MFE web.');
  }
  const install = await installFor(plan.repository, plan.evidence.commitSha, plan.projectContract, plan.sourceRoot);
  // Desenvolver installs as the person's machine does: a package outside the project is read from their own folder.
  const localPackages = plan.selection.sourceMode === 'local' ? { from: path.join(plan.sourceRoot, plan.repository.manifest.packageRoot ?? '.') } : undefined;
  const identity = { runner: plan.evidence.runnerSourceHash, sha: plan.evidence.commitSha, packageRoot: plan.repository.manifest.packageRoot ?? '.',
    node: plan.evidence.nodeVersion, registry: plan.evidence.registry };
  const fingerprint = await withDependencyKeyCache(plan.root, identity, async () => {
    const parent = await ownedPath(plan.root, 'preflight');
    await mkdir(parent, { recursive: true, mode: 0o700 });
    const temporary = await mkdtemp(path.join(parent, 'snapshot-'));
    try {
      const workspace = path.join(temporary, 'workspace');
      const staged = await plan.stageSource({ root: plan.sourceRoot, sha: plan.evidence.commitSha, destination: workspace });
      requireCondition(staged?.sha === plan.evidence.commitSha && staged.destination === workspace, 'PREFLIGHT_STALE');
      const packageWorkspace = plan.repository.manifest.packageRoot && plan.repository.manifest.packageRoot !== '.'
        ? await ownedPath(workspace, plan.repository.manifest.packageRoot, { existing: true }) : workspace;
      return await plan.fingerprintDependencies(packageWorkspace, plan.evidence.nodeVersion, plan.evidence.registry, install, undefined, localPackages);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  });
  if (!DIGEST.test(fingerprint?.key)) {
    return issue('PREFLIGHT_STALE', 'Não foi possível conferir as dependências. Verifique de novo.');
  }
  plan.evidence.dependencyKey = fingerprint.key;
  plan.evidence.lockfileAbsent = fingerprint.lockfileAbsent;
  const cached = await dependenciesCached(fingerprint.key, plan.root);
  if (cached) await settleRegistry(plan, { cached: true });
  else await settleRegistry(plan, { dependenciesStored: false });
  if (plan.evidence.registryUnavailable) return pending(`As dependências deste commit são conferidas quando ${plan.npmHost} responder.`);
  // Computing the key proves input provenance; Start installs and re-checks it.
  return { status: 'ok', message: 'Dependências conferidas. A instalação acontece ao iniciar; na primeira vez pode levar alguns minutos.' };
}

/** The registry is asked only once the dependencies are known: stored ones need no trip to it. */
export async function settleRegistry(plan, { cached = false, ...known } = {}) {
  const ask = plan.registryCheck;
  if (!ask) return;
  plan.registryCheck = undefined;
  const item = plan.items.find(({ id }) => id === 'registry');
  if (cached) return void Object.assign(item, { status: 'ok', message: `As dependências deste commit já estão baixadas: o Runner não precisa acessar ${plan.npmHost} para rodar.` });
  const started = performance.now();
  try { Object.assign(item, await ask(known)); }
  catch (error) { Object.assign(item, diagnostic('registry', error)); }
  finally { plan.timings.registry += Math.round(performance.now() - started); }
}
