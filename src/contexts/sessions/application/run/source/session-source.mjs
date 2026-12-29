import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { forSourceMode } from '../../../../projects/application/registration/catalog.mjs';
import { parseProjectContract } from '../../../../projects/application/contract/reading/project-contract.mjs';
import { withContractEnvironments } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { readContractText, readPackageText, readRevisionFile } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { resolveProjectRun } from '../../../../projects/domain/run/project-run.mjs';
import { appVersionOf } from '../../../../projects/domain/version/version-label.mjs';
import { findCommit } from '../../../../source/infrastructure/git/sources/git-refs.mjs';

/** The code of a start: which project, version and script it runs, and the copy the session works on. */
export function createSessionSource({ catalog, inspectSource, phase, root, runProfileResolver, stageSource }) {
  /** The project as the approved plan read it; a version that moved since makes the plan stale. */
  async function readProject(entry, intent, proof) {
    const registered = (await catalog(root)).find(item => item.id === intent.repositoryId);
    const found = registered && forSourceMode(registered, intent.sourceMode ?? 'local');
    requireCondition(found, 'MANIFEST_INVALID');
    const native = intent.platform !== 'web';
    const source = await inspectSource(found.id, found.checkoutPath, { 'source-mode': intent.sourceMode ?? 'local', [`${found.id}-ref`]: intent.ref, prefer: intent.branchSide });
    const sourceRoot = source.root ?? found.checkoutPath, packageRoot = found.manifest.packageRoot ?? '.';
    // Same profile rule as the planner: the project's contract, then the native default or the app's npm start.
    const projectContract = parseProjectContract(await readContractText(sourceRoot, source, packageRoot));
    const repository = { ...found, manifest: withContractEnvironments(found.manifest, projectContract) };
    const projectRun = resolveProjectRun(projectContract, { environment: intent.stage, variant: intent.variant, platform: intent.platform });
    const runProfile = runProfileResolver(repository, intent, projectRun.profile,
      native ? null : await readRevisionFile(sourceRoot, proof.commitSha, path.posix.join(packageRoot, 'package.json'), true), { contract: Boolean(projectContract) });
    requireCondition((native || runProfile?.command) && Object.hasOwn(repository.manifest.stages ?? {}, intent.stage), 'MANIFEST_INVALID');
    requireCondition(source.sha === proof.commitSha, 'PREFLIGHT_STALE');
    const commit = await findCommit(sourceRoot, proof.commitSha);
    await showCode(entry, intent, { source, sourceRoot, packageRoot, repository, projectContract, commit });
    return { native, source, sourceRoot, packageRoot, repository, projectContract, projectRun, runProfile, commit };
  }

  /** What the session shows of the code it runs. */
  async function showCode(entry, intent, { source, sourceRoot, packageRoot, repository, projectContract, commit }) {
    const stageName = projectContract?.environments?.[intent.stage]?.name;
    const appVersion = appVersionOf(await readPackageText(sourceRoot, source, packageRoot).catch(() => null));
    entry.state = { ...entry.state, ...(stageName ? { stageName } : {}), ...(appVersion ? { appVersion } : {}), sourceMode: intent.sourceMode ?? 'local',
      ...(repository.checkoutPath ? { sourcePath: repository.checkoutPath } : {}), ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}),
      commit: { ...(source.branch && source.branch !== 'DETACHED' ? { branch: source.branch } : {}), ...(commit ? { author: commit.author, message: commit.subject } : {}) } };
  }

  /** Copies the code for the session and gives the folder of its package. */
  async function copyCode(entry, intent, proof, { source, sourceRoot, repository, commit }) {
    // A Live Reload app is the folder as it is: its branch and last commit say which code it is.
    const where = intent.sourceMode === 'local' ? [source.branch !== 'DETACHED' && source.branch, commit?.subject].filter(Boolean).join(' · ') : '';
    const what = where ? `de ${where}` : intent.sourceMode === 'ref' && intent.ref ? `da versão ${intent.ref.replace(/^origin\//, '')}` : 'da versão escolhida';
    await phase(entry, 'PHASE_STAGE_SOURCE', `Copiando o código ${what} para esta sessão (a sua pasta não muda).`);
    const workspace = await ownedPath(root, `sessions/${entry.id}/workspace`);
    const staged = await stageSource({ root: sourceRoot, sha: proof.commitSha, destination: workspace });
    requireCondition(staged.sha === proof.commitSha && staged.destination === workspace, 'PREFLIGHT_STALE');
    const { packageRoot } = repository.manifest, inPackage = packageRoot && packageRoot !== '.';
    const prefix = inPackage ? `${path.posix.normalize(packageRoot).replace(/\/$/, '')}/` : '';
    entry.versionedFiles = (staged.files ?? []).filter(file => file.startsWith(prefix)).map(file => file.slice(prefix.length));
    return inPackage ? ownedPath(workspace, packageRoot, { existing: true }) : workspace;
  }

  return { readProject, copyCode };
}
