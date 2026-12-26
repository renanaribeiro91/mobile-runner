// @ts-check
import { createHash } from 'node:crypto';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { packageLayoutProblem } from '../../domain/layout/package-layout.mjs';
import { mutateCatalog } from '../../infrastructure/catalog/catalog-file.mjs';
import { loadRepositoryManifest } from '../../infrastructure/contracts/config-contracts.mjs';
import { listRepositories } from './catalog.mjs';
import { describeProject } from '../execution/describe-project.mjs';
import { inspectRepositoryPath } from './inspect-projects.mjs';
import { GIT_TIMEOUT_MS } from './register-project.constants.mjs';
import { NEW_FILE } from '../../../../shared/files/paths/owned-paths.constants.mjs';

/** The folder the person chose, as the top of a Git checkout. */
async function checkoutRoot(folder) {
  requireCondition(typeof folder === 'string' && path.isAbsolute(folder), 'ADAPTER_NOT_INSTALLED');
  try {
    const checkout = await realpath(folder);
    const { stdout } = await exec(await resolveBinary('git'), ['-C', checkout, 'rev-parse', '--show-toplevel'],
      { timeout: GIT_TIMEOUT_MS, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
    requireCondition(await realpath(stdout.trim()) === checkout, 'ADAPTER_NOT_INSTALLED');
    return checkout;
  } catch (error) { if (error instanceof RunnerError) throw error; throw new RunnerError('ADAPTER_NOT_INSTALLED'); }
}

/** A detached checkout has no branch: the commit stands in until the person picks one. */
const currentBranch = async (checkout, sha) => exec(await resolveBinary('git'), ['-C', checkout, 'symbolic-ref', '--short', 'HEAD'], { timeout: GIT_TIMEOUT_MS })
  .then(({ stdout }) => stdout.trim(), () => sha);

function chosenApp(inspected, appName) {
  requireCondition(inspected.apps.length === 1 || typeof appName === 'string', 'MULTI_APP_SELECTION_REQUIRED');
  const selected = appName ? inspected.apps.filter(item => item.name === appName) : inspected.apps;
  requireCondition(selected.length <= 1, 'MULTI_APP_SELECTION_REQUIRED');
  const [app] = selected;
  requireCondition(app, 'ADAPTER_NOT_INSTALLED');
  requireCondition(app.capabilities.web === 'STRUCTURE_VERIFIED', 'PROJECT_WEB_UNSUPPORTED');
  const layoutProblem = packageLayoutProblem(inspected, app);
  requireCondition(!layoutProblem, 'PACKAGE_LAYOUT_UNSUPPORTED', { reason: layoutProblem });
  return app;
}

/** The same folder and app always get the same id. */
function projectId(checkout, app) {
  const slug = app.packageName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55);
  requireCondition(slug.length > 0, 'ADAPTER_NOT_INSTALLED');
  return `local.${slug}-${createHash('sha256').update(`${checkout}\0${app.name}`).digest('hex').slice(0, 12)}`;
}

const addToCatalog = (root, entry) => mutateCatalog(root, entries => {
  requireCondition(!entries.some(item => item.id === entry.id), 'REPOSITORY_ALREADY_REGISTERED');
  entries.push(entry);
  return entry;
});

/** Whether the project already has files from an earlier registration; they only count when they describe this same project. */
async function alreadyDescribed(root, directory, manifest) {
  try { await mkdir(directory, { recursive: false, mode: 0o700 }); return false; }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const saved = await loadRepositoryManifest(manifest.id, root);
  requireCondition(['inspectedSha', 'repositoryPackageName', 'angularProject', 'projectRoot'].every(field => saved[field] === manifest[field]) &&
    (saved.packageRoot ?? '.') === manifest.packageRoot, 'CONTRACT_DRIFT');
  return true;
}

async function saveProject(root, entry, { manifest, configuration }) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  await mkdir(await ownedPath(root, 'projects'), { recursive: true, mode: 0o700 });
  const directory = await ownedPath(root, `projects/${entry.id}`);
  if (await alreadyDescribed(root, directory, manifest)) return addToCatalog(root, entry);
  try {
    await writeFile(await ownedPath(root, `projects/${entry.id}/manifest.json`), JSON.stringify(manifest), NEW_FILE);
    await writeFile(await ownedPath(root, `projects/${entry.id}/config.json`), JSON.stringify(configuration), NEW_FILE);
    // What was just written goes through the same schema as any other manifest.
    await loadRepositoryManifest(entry.id, root);
    return await addToCatalog(root, entry);
  } catch (error) {
    await removeTree(directory);
    throw error;
  }
}

/**
 * `nodeVersion` is the major/minor the user chose when nothing in the project declares one; it is kept in the
 * Runner's own manifest (checkouts are read-only), never written to the repository.
 *
 * @param {{ nodeVersion?: string }} [options]
 */
export async function addRepository(checkoutPath, root = dataDir, appName = undefined, options = {}) {
  const checkout = await checkoutRoot(checkoutPath);
  requireCondition(!(await listRepositories(root)).some(entry => entry.workingCopy === checkout), 'REPOSITORY_ALREADY_REGISTERED');
  const inspected = await inspectRepositoryPath(checkout);
  const app = chosenApp(inspected, appName), id = projectId(checkout, app);
  // Asked again: the inspection takes a while, and a second click may have registered it meanwhile.
  const previous = (await listRepositories(root)).find(entry => entry.id === id);
  if (previous) { requireCondition(previous.checkoutPath === checkout, 'REPOSITORY_ALREADY_REGISTERED'); return previous; }
  const defaultBranch = await currentBranch(checkout, inspected.repoSha);
  const description = await describeProject({ id, checkout, inspected, app, defaultBranch, chosenNode: options.nodeVersion });
  return saveProject(root, { id, checkoutPath: checkout, defaultBranch, addedAt: new Date().toISOString(), sourceGraph: inspected.sourceGraph }, description);
}
