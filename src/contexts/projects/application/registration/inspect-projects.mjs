import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/binary/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/binary/windows-env.mjs';
import { contractProblemText } from '../../domain/contract/contract-problems.mjs';
import { installSummary } from '../../domain/layout/package-layout.mjs';
import { declaredPlatforms } from '../../domain/run/project-run.mjs';
import { inspectCodemagic } from '../../infrastructure/inspection/ci/codemagic.mjs';
import { gitTree } from '../../infrastructure/inspection/git/git.mjs';
import { createRevision, parseJson, readNative, readNodeVersion, readPackage } from '../../infrastructure/inspection/packages/package-facts.mjs';
import { inspectPackageLayout } from '../../infrastructure/inspection/packages/package-layout.mjs';
import { parseProjectContract } from '../contract/reading/project-contract.mjs';
import { PROJECT_CONTRACT_FILE } from '../contract/reading/project-contract.constants.mjs';
import { MAX_PACKAGES, MAX_CONFIGURATIONS, CONTRACT_BYTES, ATTRIBUTES_BYTES } from './inspect-projects.constants.mjs';
import { ANGULAR_NAME, CONFIGURATION_NAME } from '../../domain/layout/angular-names.constants.mjs';
import { COMMIT_SHA } from '../../../../shared/domain/values/state/digests.constants.mjs';

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const verified = (found, otherwise = 'UNVERIFIED') => found ? 'STRUCTURE_VERIFIED' : otherwise;

/** Resolve a local ref without fetching or changing the consumer checkout. */
export async function inspectRepositoryPath(checkoutPath, ref = 'HEAD') {
  requireCondition(typeof checkoutPath === 'string' && path.isAbsolute(checkoutPath) &&
    typeof ref === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(ref) &&
    !ref.split('/').includes('..'), 'GIT_REF_INVALID');
  let checkout, top, sha;
  try {
    checkout = await realpath(checkoutPath);
    const git = await resolveBinary('git');
    const options = { encoding: 'utf8', timeout: 20000, maxBuffer: 4096,
      env: { ...windowsChildEnv(), PATH: process.env.PATH ?? '', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' } };
    top = (await exec(git, ['-C', checkout, 'rev-parse', '--show-toplevel'], options)).stdout.trim();
    sha = (await exec(git, ['-C', checkout, 'rev-parse', '--verify', `${ref}^{commit}`], options)).stdout.trim();
  } catch { throw new RunnerError('GIT_REFERENCE_UNAVAILABLE'); }
  requireCondition(await realpath(top) === checkout && COMMIT_SHA.test(sha), 'GIT_REFERENCE_UNAVAILABLE');
  return inspectProjects({ checkout, sha });
}

function targetOf(project, name) {
  return project?.architect?.[name] ?? project?.targets?.[name];
}

function validRoot(root) {
  return root === '' || root === '.' || (typeof root === 'string' && !root.startsWith('/') &&
    !root.includes('\\') && root.split('/').every(part => part && part !== '.' && part !== '..'));
}

/** The project's own contract (or a start script) says how it runs on the web; Vite apps often only have "dev". */
async function readContract(revision, { at }) {
  const file = at(PROJECT_CONTRACT_FILE);
  if (!revision.has(file)) return null;
  try {
    const document = parseProjectContract(await revision.read(file, { maxBytes: CONTRACT_BYTES }));
    return { platforms: declaredPlatforms(document), ...(document.install ? { install: document.install } : {}), ...(document.variants ? { variants: Object.keys(document.variants) } : {}),
      environments: Object.fromEntries(Object.entries(document.environments).map(([id, environment]) => [id, { name: environment.name ?? id }])) };
  } catch (error) { return { invalid: error.details ? contractProblemText(error.details) : 'PROJECT_CONTRACT_INVALID' }; }
}

/** The apps an angular.json holds; what is wrong with one of them goes to `issues` and the others still count. */
async function angularApps(revision, { root: packageRoot, at, files }, facts, issues) {
  const angular = parseJson(await revision.evidence(facts, files.angular, 'angular-inspector'));
  requireCondition(isRecord(angular?.projects), 'INSPECTION_INVALID');
  const apps = [];
  for (const [name, project] of Object.entries(angular.projects)) {
    if (!ANGULAR_NAME.test(name) || !project || typeof project !== 'object') { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
    const serve = targetOf(project, 'serve'), build = targetOf(project, 'build');
    if (project.projectType === 'library' || (!serve && !build)) continue;
    const declared = project.root ?? '.';
    if (!validRoot(declared)) { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
    const projectRoot = declared === '' || declared === '.' ? packageRoot : at(declared);
    if (projectRoot !== '.' && !revision.names.some(file => file.startsWith(`${projectRoot}/`))) { issues.push({ code: 'APP_ROOT_MISSING', packageRoot, projectRoot }); continue; }
    apps.push({ name, projectRoot, kind: 'angular', targets: { serve: Boolean(serve), build: Boolean(build) },
      // Build configurations name the project's own environments (development, staging, production…).
      angularConfigurations: Object.keys(build?.configurations ?? {}).filter(key => CONFIGURATION_NAME.test(key)).slice(0, MAX_CONFIGURATIONS) });
  }
  return apps;
}

async function ionicApp(revision, { root, pkg, files }, facts, contract) {
  if (files.ionic) parseJson(await revision.evidence(facts, files.ionic, 'ionic-inspector'));
  const serve = typeof pkg.scripts?.start === 'string' || Boolean(contract?.platforms?.includes('web'));
  return { name: pkg.name, projectRoot: root, kind: 'ionic', targets: { serve, build: typeof pkg.scripts?.build === 'string' } };
}

/** The apps of one package.json, with what the commit proves about each. */
async function inspectPackage(revision, packagePath, packageLayout, { facts, issues }) {
  const project = await readPackage(revision, packagePath, facts);
  const { root: packageRoot, at, pkg, files, nodeEngine } = project;
  const layout = packageLayout.projects.find(item => item.root === packageRoot);
  requireCondition(layout, 'INSPECTION_INVALID');
  const hasApp = Boolean(files.angular || files.ionic || files.capacitor);
  if (hasApp) {
    requireCondition(typeof pkg.name === 'string' && pkg.name.length > 0 && pkg.name.length <= 214, 'INSPECTION_INVALID');
    facts.push(...layout.evidence.filter(fact => fact.relativePath !== packagePath));
    issues.push(...layout.issues.map(code => ({ code, packageRoot })));
    if (pkg.workspaces !== undefined) issues.push({ code: 'WORKSPACE_ROOT_APP_REVIEW_REQUIRED', packageRoot });
  }
  await readNodeVersion(revision, project, facts);
  const native = await readNative(revision, project, facts);
  if (!hasApp) return [];
  const contract = await readContract(revision, project);
  const apps = files.angular ? await angularApps(revision, project, facts, issues) : [await ionicApp(revision, project, facts, contract)];
  return apps.map(app => ({ ...app, packageName: pkg.name, packageRoot, packageManager: layout.packageManager, lockfiles: layout.lockfiles, nodeEngine,
    capabilities: { web: verified(app.targets.serve && app.targets.build, 'NEEDS_REVIEW'), android: verified(native && revision.has(at('android/app/build.gradle'))), ios: verified(native && files.xcode) },
    ...(native ? { native } : {}), ...(contract ? { contract } : {}), evidence: facts }));
}

/** Source-only discovery. The returned capabilities are structural, never runtime READY. */
export async function inspectProjects({ checkout, sha }) {
  const tree = await gitTree(checkout, sha), revision = createRevision({ checkout, sha, tree });
  const packageLayout = await inspectPackageLayout({ checkout, sha, tree });
  const packages = revision.names.filter(name => path.posix.basename(name) === 'package.json').sort();
  requireCondition(packages.length <= MAX_PACKAGES, 'INSPECTION_LIMIT');
  const apps = [], facts = [], issues = [];
  for (const packagePath of packages) {
    const own = [];
    apps.push(...await inspectPackage(revision, packagePath, packageLayout, { facts: own, issues }));
    facts.push(...own);
  }
  for (const app of apps) app.install = installSummary(packageLayout, app);
  if (tree.submodules.length) issues.push({ code: 'SUBMODULE_UNVERIFIED', paths: tree.submodules });
  if (revision.has('.gitattributes') && /\bfilter=lfs\b/.test(await revision.evidence(facts, '.gitattributes', 'git-inspector', { maxBytes: ATTRIBUTES_BYTES }))) issues.push({ code: 'LFS_UNVERIFIED' });
  const codemagic = revision.has('codemagic.yaml') ? inspectCodemagic(await revision.evidence(facts, 'codemagic.yaml', 'workflow-inspector', { maxBytes: CONTRACT_BYTES })) : null;
  if (codemagic?.status === 'unsupported') issues.push({ code: codemagic.code, fields: codemagic.fields });
  return { schemaVersion: 1, inspectorVersion: 1, repoSha: sha, apps, facts, issues, codemagic, packageLayout, sourceGraph: sourceGraphOf(sha, apps),
    limits: { maxPackages: MAX_PACKAGES, scriptsExecuted: false, sourceOnly: true } };
}

function sourceGraphOf(sha, apps) {
  const projects = [...new Set(apps.map(app => app.packageRoot))].sort().map(root => {
    const own = apps.filter(app => app.packageRoot === root);
    return { root, packageManager: own[0].packageManager, apps: own.map(app => ({ name: app.name, kind: app.kind, root: app.projectRoot, capabilities: app.capabilities, ...(app.native ? { native: app.native } : {}),
      evidence: app.evidence.map(fact => ({ path: fact.relativePath, sha256: fact.observed })) })) };
  });
  return { connection: { kind: 'local-git', credentialState: 'NOT_INSPECTED' }, repository: { sha, projects } };
}
