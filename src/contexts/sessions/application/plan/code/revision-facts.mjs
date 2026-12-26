import { inspectProjects, inspectRepositoryPath } from '../../../../projects/application/registration/inspect-projects.mjs';
import { installSpec } from '../../../../projects/domain/layout/package-layout.mjs';
import { projectInstallCommand } from '../../../../projects/application/contract/reading/contract-fields.mjs';
import { readPackageText } from '../../../../projects/application/contract/reading/revision-files.mjs';
import { appVersionOf } from '../../../../projects/domain/version/version-label.mjs';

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

/** The version a plan shows: read by the same rule as the session start (the folder for Live Reload, the commit for a Branch). */
export async function shownVersionOf(root, source, packageRoot) {
  const version = source ? appVersionOf(await readPackageText(root, source, packageRoot ?? '.').catch(() => null)) : undefined;
  return version ? { appVersion: version } : {};
}
