import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { findRepository, forSourceMode } from '../../../projects/application/catalog.mjs';
import { resolveRunProfile } from '../../../projects/application/run-profile.mjs';
import { packageLayoutProblem } from '../../../projects/application/inspect-projects.mjs';
import { PROJECT_CONTRACT_FILE, parseProjectContract, withContractEnvironments, withContractNode, withContractPlatforms } from '../../../projects/application/project-contract.mjs';
import { readContractText, readRevisionFile } from '../../../projects/application/revision-files.mjs';
import { resolveProjectRun } from '../../../projects/domain/project-run.mjs';
import { inspectGitSource } from '../../../source/infrastructure/git-sources.mjs';
import { gitBlobFact, packageEvidence, runnerManifestEvidence, runnerSourceHash } from '../../../source/infrastructure/source-evidence.mjs';
import { cachedIndex } from '../../../toolchain/infrastructure/node-runtime.mjs';
import { issue, pending } from './plan-report.mjs';
import { inspectedRevision } from './revision-facts.mjs';

const commits = count => `${count} ${count === 1 ? 'commit' : 'commits'}`;
const COMMIT_DATE = { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' };
/** The branch could not be refreshed from the server: says which version runs instead, so the person knows what they are testing. */
const staleBranchMessage = (branch, source) => `Não foi possível atualizar a ${branch} do servidor (${source.accessDenied ? 'o servidor recusou o acesso' : 'sem conexão com o servidor'}). Vai rodar a última versão baixada: ${source.sha.slice(0, 7)}, de ${new Date(source.lastCommit.committedAt).toLocaleString('pt-BR', COMMIT_DATE).replace(',', ' às')}. Conecte-se e clique em Verificar para pegar a mais recente.`;
const divergedMessage = split => `A branch local está${split ? ` ${commits(split.ahead)} à frente e ${commits(split.behind)} atrás do remoto` : ' em outro caminho que o remoto'}; vou usar a local. Para usar o remoto, atualize a branch na pasta do projeto.`;

export async function checkBranch(plan) {
  if (typeof plan.selection.repositoryId !== 'string' || !plan.selection.repositoryId) {
    return issue('ADAPTER_NOT_INSTALLED', 'Escolha um projeto cadastrado.');
  }
  const registered = await findRepository(plan.root, plan.selection.repositoryId, { optional: true });
  plan.repository = registered && forSourceMode(registered, plan.selection.sourceMode);
  if (!plan.repository) return issue('ADAPTER_NOT_INSTALLED', 'Esse projeto não está cadastrado.');
  plan.gitSource = await inspectGitSource(plan.repository.id, plan.repository.checkoutPath, {
    'source-mode': plan.selection.sourceMode, [`${plan.repository.id}-ref`]: plan.selection.ref, fetch: plan.selection.sourceMode === 'ref', prefer: plan.selection.branchSide,
  });
  plan.sourceRoot = plan.gitSource.root ?? plan.repository.checkoutPath;
  if (!/^[a-f0-9]{40,64}$/.test(plan.gitSource.sha)) {
    return pending('Atualize as versões do projeto antes de verificar de novo.');
  }
  let packageName;
  // Independent git reads of the same commit run together: each one is a process spawn.
  const [packageRead, contractRead] = await Promise.allSettled([
    readRevisionFile(plan.sourceRoot, plan.gitSource.sha, path.posix.join(plan.repository.manifest.packageRoot ?? '.', 'package.json')),
    readContractText(plan.sourceRoot, plan.gitSource, plan.repository.manifest.packageRoot ?? '.'),
  ]);
  try {
    if (packageRead.status === 'rejected') throw packageRead.reason;
    plan.selectedPackageText = packageRead.value;
    packageName = JSON.parse(plan.selectedPackageText).name;
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 128) return issue('CONTRACT_DRIFT', 'O package.json desta versão do código está ausente ou inválido.');
    throw error;
  }
  // The registered folder is the project: a version whose package.json names another package is another repository's code.
  if (packageName !== plan.repository.manifest.repositoryPackageName) return issue('CONTRACT_DRIFT', `Esta versão do código traz o package.json de ${packageName || 'um pacote sem nome'}, mas a pasta cadastrada é do projeto ${plan.repository.manifest.repositoryPackageName}. Confira a branch escolhida ou a pasta cadastrada.`);
  if (contractRead.status === 'rejected') throw contractRead.reason;
  plan.projectContractText = contractRead.value;
  plan.projectContract = parseProjectContract(plan.projectContractText);
  plan.repository = { ...plan.repository, manifest: withContractEnvironments(withContractPlatforms(plan.repository.manifest, plan.projectContract), plan.projectContract) };
  plan.projectRun = resolveProjectRun(plan.projectContract, { environment: plan.selection.stage, variant: plan.selection.variant, platform: plan.selection.platform }, { scripts: JSON.parse(plan.selectedPackageText)?.scripts ?? {} });
  plan.runProfile = resolveRunProfile(plan.repository, plan.selection, plan.projectRun.profile, plan.selectedPackageText, { contract: Boolean(plan.projectContract) });
  plan.evidence.commitSha = plan.gitSource.sha;
  plan.evidence.gitMode = plan.gitSource.mode;
  plan.pipelineVariables = { MR_ENVIRONMENT: plan.selection.stage, MR_PLATFORM: plan.selection.platform, MR_VARIANT: plan.selection.variant ?? '' };
  const { missing } = plan.projectRun;
  if (missing.length) return issue('PIPELINE_SCRIPT_MISSING', `${missing.length > 1 ? 'Os scripts' : 'O script'} ${missing.map(name => `"${name}"`).join(', ')} ${missing.length > 1 ? 'não existem' : 'não existe'} no package.json desta versão do código. Escolha scripts que existam no projeto, no ${PROJECT_CONTRACT_FILE}.`);
  if (plan.projectContract && !plan.projectRun.declared && Object.hasOwn(plan.projectContract.environments, plan.selection.stage) && (!plan.projectContract.variants || Object.hasOwn(plan.projectContract.variants, plan.selection.variant))) {
    return issue('PROJECT_PLATFORM_NOT_CONFIGURED', plan.projectRun.reason);
  }
  plan.showPipeline();
  // Any branch or commit runs: the selected commit is inspected below instead of the one seen at registration.
  if (plan.repository.manifest.kind === 'app') {
    const inspected = await inspectedRevision(plan.sourceRoot, plan.gitSource.sha, plan.sourceRoot !== plan.repository.checkoutPath);
    const app = inspected.apps.find(item => item.name === plan.repository.manifest.angularProject &&
      item.packageRoot === plan.repository.manifest.packageRoot && item.projectRoot === plan.repository.manifest.projectRoot);
    if (app?.capabilities.web !== 'STRUCTURE_VERIFIED') return issue('PROJECT_WEB_UNSUPPORTED', 'O Runner não encontrou como rodar este app na Web (faltam os alvos serve e build do Angular/Ionic).');
    plan.nativeFacts = app?.native ?? null;
    const layoutProblem = packageLayoutProblem(inspected, app);
    if (layoutProblem) return issue('PACKAGE_LAYOUT_UNSUPPORTED', `O layout de dependências deste app não é suportado: ${layoutProblem}.`);
  }
  const packageSource = packageEvidence(plan.selectedPackageText, plan.gitSource.sha, path.posix.join(plan.repository.manifest.packageRoot ?? '.', 'package.json'));
  const runnerRoot = fileURLToPath(new URL('../../../../', import.meta.url));
  plan.evidence.runnerSourceHash = await runnerSourceHash(runnerRoot);
  plan.evidence.sourceGraph = { schemaVersion: 1, inspectorVersion: 2, fileSha256: packageSource.fileSha256,
    runnerFiles: await runnerManifestEvidence(runnerRoot, plan.repository.manifest, plan.root), facts: packageSource.facts };
  if (plan.projectContractText !== null) plan.evidence.sourceGraph.facts.push(gitBlobFact(plan.projectContractText, plan.gitSource.sha, path.posix.join(plan.repository.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE), 'project-contract'));
  const warnings = [
    ...(plan.gitSource.offline ? [staleBranchMessage(plan.selection.ref ?? plan.gitSource.branch, plan.gitSource)] : []),
    ...(plan.gitSource.resolution === 'diverged' ? [divergedMessage(plan.gitSource.split)] : []),
  ];
  if (warnings.length) return { status: 'warn', ...(plan.gitSource.offline ? { code: plan.gitSource.accessDenied ? 'BRANCH_REMOTE_ACCESS_DENIED' : 'BRANCH_REMOTE_UNREACHABLE' } : {}), message: warnings.join(' ') };
  return { status: 'ok', quiet: true, message: 'Código encontrado.' };
}

export async function checkNode(plan) {
  if (!plan.repository || !plan.evidence.commitSha) return pending(plan.branchPending('a versão do Node'));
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
  const parent = await ownedPath(plan.root, 'preflight');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const temporary = await mkdtemp(path.join(parent, 'node-'));
  try {
    await writeFile(path.join(temporary, 'package.json'), plan.selectedPackageText, { flag: 'wx', mode: 0o600 });
    const nodeManifest = withContractNode(plan.repository.manifest, plan.projectContract);
    const nodeKind = nodeManifest.nodeVersionSource?.kind;
    const nodeVersionFile = nodeKind === 'engine' || nodeKind === 'fixed' ? null : nodeKind === 'node-version' ? '.node-version' : '.nvmrc';
    const nodeVersionPath = nodeVersionFile && path.posix.join(plan.repository.manifest.packageRoot ?? '.', nodeVersionFile);
    const content = nodeVersionPath ? await readRevisionFile(plan.sourceRoot, plan.evidence.commitSha, nodeVersionPath, true) : null;
    if (content !== null) {
      plan.evidence.sourceGraph?.facts.push(gitBlobFact(content, plan.evidence.commitSha, nodeVersionPath, 'node-runtime'));
      await writeFile(path.join(temporary, nodeVersionFile), content, { flag: 'wx', mode: 0o600 });
    }
    try { plan.nodeRuntime = await plan.runtimeResolver(temporary, nodeManifest, { env: plan.env, runtimeDir: path.join(plan.root, 'runtimes'), indexProvider }); }
    catch (error) {
      // The Runner installs the Node the project declares when the session starts, so an exact missing version is information, not a blocker.
      const version = error?.code === 'NODE_RUNTIME_MISSING' ? error.details?.version : undefined;
      if (error?.code === 'NODE_RUNTIME_MISSING' && typeof version === 'string' && /^\d+(\.\d+)?$/.test(version)) {
        return issue('NODE_RUNTIME_MISSING', `O Node ${version} não está instalado e o Runner não alcançou a lista de versões para instalar a mais recente dele. Confira a conexão e verifique de novo.`);
      }
      if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw error;
      plan.evidence.nodeVersion = version;
      return { status: 'warn', message: `O Node ${version} será instalado ao iniciar a sessão.` };
    }
    plan.evidence.nodeVersion = plan.nodeRuntime.version;
    return { status: 'ok', message: `Node ${plan.nodeRuntime.version} pronto para este projeto.` };
  } finally { await rm(temporary, { recursive: true, force: true }); }
}
