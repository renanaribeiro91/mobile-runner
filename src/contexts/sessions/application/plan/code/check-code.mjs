import path from 'node:path';
import { productRoot } from '../../../../../shared/files/paths/paths.mjs';
import { findRepository, forSourceMode } from '../../../../projects/application/registration/catalog.mjs';
import { parseProjectContract } from '../../../../projects/application/contract/reading/project-contract.mjs';
import { withContractEnvironments, withContractPlatforms } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../../projects/application/contract/reading/project-contract.constants.mjs';
import { readContractText, readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { resolveRunProfile } from '../../../../projects/application/execution/run-profile.mjs';
import { packageLayoutProblem } from '../../../../projects/domain/layout/package-layout.mjs';
import { resolveProjectRun } from '../../../../projects/domain/run/project-run.mjs';
import { inspectGitSource } from '../../../../source/infrastructure/git/sources/git-sources.mjs';
import { REMOTE_PROBLEMS } from '../../../../source/infrastructure/git/sources/git-sources.constants.mjs';
import { gitBlobFact, packageEvidence, runnerManifestEvidence } from '../../../../source/infrastructure/evidence/source-evidence.mjs';
import { runnerSourceHash } from '../../../../source/infrastructure/evidence/runner-source.mjs';
import { issue, pending } from '../report/plan-report.mjs';
import { inspectedRevision } from './revision-facts.mjs';
import { COMMIT_DATE, STALE_REASON } from './check-code.constants.mjs';
import { COMMIT_SHA } from '../../../../../shared/domain/values/state/digests.constants.mjs';

const commits = count => `${count} ${count === 1 ? 'commit' : 'commits'}`;
/** The branch could not be refreshed from the server: says which version runs instead, so the person knows what they are testing. */
const staleBranchMessage = (branch, source) => `Não foi possível atualizar a ${branch} do servidor (${STALE_REASON[source.remoteProblem]}). Vai rodar a última versão baixada: ${source.sha.slice(0, 7)}, de ${new Date(source.lastCommit.committedAt).toLocaleString('pt-BR', COMMIT_DATE).replace(',', ' às')}. Para tentar a mais recente, clique em Verificar.`;
const divergedMessage = split => `A branch local está${split ? ` ${commits(split.ahead)} à frente e ${commits(split.behind)} atrás do remoto` : ' em outro caminho que o remoto'}; vou usar a local. Para usar o remoto, atualize a branch na pasta do projeto.`;

const inPackage = (plan, name) => path.posix.join(plan.repository.manifest.packageRoot ?? '.', name);

/** The registered project and the commit the person chose. */
async function chooseSource(plan) {
  const { repositoryId, sourceMode, ref, branchSide } = plan.selection;
  if (typeof repositoryId !== 'string' || !repositoryId) return issue('ADAPTER_NOT_INSTALLED', 'Escolha um projeto cadastrado.');
  const registered = await findRepository(plan.root, repositoryId, { optional: true });
  plan.repository = registered && forSourceMode(registered, sourceMode);
  if (!plan.repository) return issue('ADAPTER_NOT_INSTALLED', 'Esse projeto não está cadastrado.');
  plan.gitSource = await inspectGitSource(plan.repository.id, plan.repository.checkoutPath, {
    'source-mode': sourceMode, [`${plan.repository.id}-ref`]: ref, fetch: sourceMode === 'ref', prefer: branchSide,
  });
  plan.sourceRoot = plan.gitSource.root ?? plan.repository.checkoutPath;
  return COMMIT_SHA.test(plan.gitSource.sha) ? null : pending('Atualize as versões do projeto antes de verificar de novo.');
}

/** The package.json and the contract of that commit. */
async function readProject(plan) {
  // Independent git reads of the same commit run together: each one is a process spawn.
  const [packageRead, contractRead] = await Promise.allSettled([
    readRevisionFile(plan.sourceRoot, plan.gitSource.sha, inPackage(plan, 'package.json')),
    readContractText(plan.sourceRoot, plan.gitSource, plan.repository.manifest.packageRoot ?? '.'),
  ]);
  let packageName;
  try {
    if (packageRead.status === 'rejected') throw packageRead.reason;
    plan.selectedPackageText = packageRead.value;
    packageName = JSON.parse(plan.selectedPackageText).name;
  } catch (error) {
    if (error instanceof SyntaxError || error.code === 128) return issue('CONTRACT_DRIFT', 'O package.json desta versão do código está ausente ou inválido.');
    throw error;
  }
  // The registered folder is the project: a version whose package.json names another package is another repository's code.
  const expected = plan.repository.manifest.repositoryPackageName;
  if (packageName !== expected) return issue('CONTRACT_DRIFT', `Esta versão do código traz o package.json de ${packageName || 'um pacote sem nome'}, mas a pasta cadastrada é do projeto ${expected}. Confira a branch escolhida ou a pasta cadastrada.`);
  if (contractRead.status === 'rejected') throw contractRead.reason;
  plan.projectContractText = contractRead.value;
  plan.projectContract = parseProjectContract(plan.projectContractText);
  return null;
}

/** How this environment runs on this platform, by the contract or by what the project already has. */
function chooseRun(plan) {
  const { stage, variant, platform } = plan.selection, contract = plan.projectContract;
  plan.repository = { ...plan.repository, manifest: withContractEnvironments(withContractPlatforms(plan.repository.manifest, contract), contract) };
  plan.projectRun = resolveProjectRun(contract, { environment: stage, variant, platform }, { scripts: JSON.parse(plan.selectedPackageText)?.scripts ?? {} });
  plan.runProfile = resolveRunProfile(plan.repository, plan.selection, plan.projectRun.profile, plan.selectedPackageText, { contract: Boolean(contract) });
  plan.evidence.commitSha = plan.gitSource.sha;
  plan.evidence.gitMode = plan.gitSource.mode;
  plan.pipelineVariables = { MR_ENVIRONMENT: stage, MR_PLATFORM: platform, MR_VARIANT: variant ?? '' };
  const { missing, declared, reason } = plan.projectRun, many = missing.length > 1;
  if (missing.length) return issue('PIPELINE_SCRIPT_MISSING', `${many ? 'Os scripts' : 'O script'} ${missing.map(name => `"${name}"`).join(', ')} ${many ? 'não existem' : 'não existe'} no package.json desta versão do código. Escolha scripts que existam no projeto, no ${PROJECT_CONTRACT_FILE}.`);
  const knownCell = contract && Object.hasOwn(contract.environments, stage) && (!contract.variants || Object.hasOwn(contract.variants, variant));
  if (knownCell && !declared) return issue('PROJECT_PLATFORM_NOT_CONFIGURED', reason);
  plan.showPipeline();
  return null;
}

/** Any branch or commit runs: the chosen commit is inspected instead of the one seen at registration. */
async function inspectApp(plan) {
  const { manifest, checkoutPath } = plan.repository;
  if (manifest.kind !== 'app') return null;
  const inspected = await inspectedRevision(plan.sourceRoot, plan.gitSource.sha, plan.sourceRoot !== checkoutPath);
  const app = inspected.apps.find(item => item.name === manifest.angularProject && item.packageRoot === manifest.packageRoot && item.projectRoot === manifest.projectRoot);
  if (app?.capabilities.web !== 'STRUCTURE_VERIFIED') return issue('PROJECT_WEB_UNSUPPORTED', 'O Runner não encontrou como rodar este app na Web (faltam os alvos serve e build do Angular/Ionic).');
  plan.nativeFacts = app.native ?? null;
  const layoutProblem = packageLayoutProblem(inspected, app);
  return layoutProblem ? issue('PACKAGE_LAYOUT_UNSUPPORTED', `O layout de dependências deste app não é suportado: ${layoutProblem}.`) : null;
}

async function noteSources(plan) {
  const { sha } = plan.gitSource;
  const { fileSha256, facts } = packageEvidence(plan.selectedPackageText, sha, inPackage(plan, 'package.json'));
  if (plan.projectContractText !== null) facts.push(gitBlobFact(plan.projectContractText, sha, inPackage(plan, PROJECT_CONTRACT_FILE), 'project-contract'));
  plan.evidence.runnerSourceHash = await runnerSourceHash(productRoot);
  plan.evidence.sourceGraph = { schemaVersion: 1, inspectorVersion: 2, fileSha256,
    runnerFiles: await runnerManifestEvidence(productRoot, plan.repository.manifest, plan.root), facts };
}

function branchReport({ gitSource, selection }) {
  const warnings = [
    ...(gitSource.offline ? [staleBranchMessage(selection.ref ?? gitSource.branch, gitSource)] : []),
    ...(gitSource.resolution === 'diverged' ? [divergedMessage(gitSource.split)] : []),
  ];
  if (!warnings.length) return { status: 'ok', quiet: true, message: 'Código encontrado.' };
  return { status: 'warn', ...(gitSource.offline ? { code: REMOTE_PROBLEMS[gitSource.remoteProblem] } : {}), message: warnings.join(' ') };
}

/** The chosen version of the code: found, of this project, and with a way to run here. Each step stops the check with what the person must fix. */
export async function checkBranch(plan) {
  for (const step of [chooseSource, readProject, chooseRun, inspectApp]) {
    const problem = await step(plan);
    if (problem) return problem;
  }
  await noteSources(plan);
  return branchReport(plan);
}
