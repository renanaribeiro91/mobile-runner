import { androidFacts, androidTasks, capacitorConfigFacts, capacitorPackageFacts, iosFacts } from '../infrastructure/inspection/native.mjs';
import path from 'node:path';
import { execFile } from '../../../shared/process/child.mjs';
import { realpath } from 'node:fs/promises';
import { promisify } from 'node:util';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { gitBlobFact } from '../../source/infrastructure/source-evidence.mjs';
import { gitText, gitTree } from '../infrastructure/inspection/git.mjs';
import { inspectPackageLayout } from '../infrastructure/inspection/package-layout.mjs';
import { inspectCodemagic } from '../infrastructure/inspection/codemagic.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { commandText } from '../../../shared/domain/pipeline.mjs';
import { installCommand } from '../../toolchain/domain/install-command.mjs';
import { PACKAGE_MANAGER_VERSIONS } from '../../toolchain/infrastructure/toolchains.mjs';
import { windowsChildEnv } from '../../../shared/process/windows-env.mjs';

const posix = path.posix;
const at = (root, name) => root === '.' ? name : posix.join(root, name);
const rootOf = name => posix.dirname(name);
const projectName = /^[A-Za-z0-9_.@/-]{1,120}$/;
const exec = promisify(execFile);
const LAYOUT_PROBLEMS = [
  ['WORKSPACE_ROOT_APP_REVIEW_REQUIRED', 'o app é a raiz de um workspace; cadastre um app que seja membro dele, como apps/<nome>'],
  ['WORKSPACE_PATTERN_UNSUPPORTED', 'o workspace usa um padrão de pastas que o Runner não entende; use caminhos literais ou um "*" no fim, como "apps/*"'],
  ['NESTED_WORKSPACE_REVIEW_REQUIRED', 'há workspaces dentro de workspaces; deixe um único workspace, na raiz'],
  ['PACKAGE_MANAGER_CONFLICT', 'o lockfile não bate com o "packageManager" do package.json; mantenha só o lockfile do gerenciador declarado'],
  ['MULTIPLE_LOCKFILES', 'há mais de um lockfile; mantenha só o do gerenciador do projeto'],
  ['PACKAGE_MANAGER_UNKNOWN', 'o "packageManager" do package.json não é válido; use "npm@x", "yarn@x" ou "pnpm@x" com a versão'],
];

/** Why the app's dependency layout is not supported, as a sentence that also says the fix; null when it is supported. */
export function packageLayoutProblem(report, app) {
  const project = report.packageLayout?.projects.find(item => item.root === app?.packageRoot);
  if (project?.packageManager === 'bun') return 'o bun ainda não é suportado; use npm, yarn ou pnpm';
  if (project?.yarnBerry && !project.packageManagerSpec) return 'yarn moderno sem "packageManager" no package.json; declare a versão, como "yarn@4.9.2"';
  const codes = [...(project?.issues ?? []), ...report.issues.filter(issue => issue.packageRoot === app?.packageRoot).map(issue => issue.code)];
  const found = LAYOUT_PROBLEMS.find(([code]) => codes.includes(code));
  if (found) return found[1];
  return project && project.status !== 'NEEDS_REVIEW' ? null : 'o layout de dependências precisa de revisão; confira lockfile e "packageManager"';
}

/** How the app's dependencies install: manager and version, where the workspace root and members are, and the project's own command. */
export function installSpec(layout, packageRoot, command) {
  const project = layout?.projects.find(item => item.root === packageRoot);
  const manager = project?.packageManager ?? 'npm';
  const root = project?.workspaceRoot ?? packageRoot;
  const declared = project?.packageManagerSpec?.slice(manager.length + 1).split('+')[0];
  const lock = project?.lockfiles.find(name => posix.dirname(name) === root);
  return { manager, version: manager === 'npm' ? null : declared ?? PACKAGE_MANAGER_VERSIONS[manager], berry: Boolean(project?.yarnBerry),
    root: posix.relative(packageRoot, root) || '.', lockfile: lock ? posix.basename(lock) : null,
    members: (layout?.projects ?? []).filter(item => item.workspaceRoot === root).map(item => posix.relative(root, item.root)),
    ...(command ? { command } : {}) };
}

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
  requireCondition(await realpath(top) === checkout && /^[a-f0-9]{40,64}$/.test(sha), 'GIT_REFERENCE_UNAVAILABLE');
  return inspectProjects({ checkout, sha });
}

function parseJson(source) {
  try { return JSON.parse(source); }
  catch { throw new RunnerError('INSPECTION_INVALID'); }
}

function targetOf(project, name) {
  return project?.architect?.[name] ?? project?.targets?.[name];
}

function validRoot(root) {
  return root === '' || root === '.' || (typeof root === 'string' && !root.startsWith('/') &&
    !root.includes('\\') && root.split('/').every(part => part && part !== '.' && part !== '..'));
}

/** Source-only discovery. The returned capabilities are structural, never runtime READY. */
export async function inspectProjects({ checkout, sha }) {
  const tree = await gitTree(checkout, sha);
  const packageLayout = await inspectPackageLayout({ checkout, sha, tree });
  const names = [...tree.files.keys()];
  const packages = names.filter(name => posix.basename(name) === 'package.json');
  requireCondition(packages.length <= 32, 'INSPECTION_LIMIT');
  const apps = [], facts = [], issues = [];
  for (const packagePath of packages.sort()) {
    const packageRoot = rootOf(packagePath);
    const packageSource = await gitText(checkout, sha, tree, packagePath);
    const pkg = parseJson(packageSource);
    requireCondition(pkg && typeof pkg === 'object' && !Array.isArray(pkg), 'INSPECTION_INVALID');
    const packageFacts = [gitBlobFact(packageSource, sha, packagePath, 'project-inspector')];
    const angularPath = at(packageRoot, 'angular.json');
    const ionicPath = at(packageRoot, 'ionic.config.json');
    const capacitorPath = ['capacitor.config.ts', 'capacitor.config.js', 'capacitor.config.json']
      .map(name => at(packageRoot, name)).find(name => tree.files.has(name));
    const hasApp = tree.files.has(angularPath) || tree.files.has(ionicPath) || Boolean(capacitorPath);
    const layout = packageLayout.projects.find(item => item.root === packageRoot);
    requireCondition(layout, 'INSPECTION_INVALID');
    if (hasApp) {
      requireCondition(typeof pkg.name === 'string' && pkg.name.length > 0 && pkg.name.length <= 214, 'INSPECTION_INVALID');
      packageFacts.push(...layout.evidence.filter(fact => fact.relativePath !== packagePath));
      issues.push(...layout.issues.map(code => ({ code, packageRoot })));
      if (pkg.workspaces !== undefined) issues.push({ code: 'WORKSPACE_ROOT_APP_REVIEW_REQUIRED', packageRoot });
    }
    const { packageManager, lockfiles } = layout;
    const nodeVersionPath = ['.nvmrc', '.node-version'].map(name => at(packageRoot, name)).find(name => tree.files.has(name));
    const nodeEngine = typeof pkg.engines?.node === 'string' && /^(?:>=|\^|~)?\s*\d+(?:\.\d+){0,2}$/.test(pkg.engines.node.trim())
      ? pkg.engines.node.trim() : null;
    if (nodeVersionPath) {
      const version = await gitText(checkout, sha, tree, nodeVersionPath, { maxBytes: 4096 });
      packageFacts.push(gitBlobFact(version, sha, nodeVersionPath, 'toolchain'));
    }
    let nativeFacts = null;
    if (capacitorPath) {
      const source = await gitText(checkout, sha, tree, capacitorPath);
      packageFacts.push(gitBlobFact(source, sha, capacitorPath, 'capacitor-inspector'));
      nativeFacts = { capacitor: { ...capacitorConfigFacts(source, capacitorPath), ...capacitorPackageFacts(pkg) }, android: null, ios: null };
      const gradlePath = ['build.gradle', 'build.gradle.kts'].map(name => at(packageRoot, `android/app/${name}`)).find(name => tree.files.has(name));
      if (gradlePath) {
        const gradle = await gitText(checkout, sha, tree, gradlePath);
        packageFacts.push(gitBlobFact(gradle, sha, gradlePath, 'android-inspector'));
        const variablesPath = at(packageRoot, 'android/variables.gradle');
        const variables = tree.files.has(variablesPath) ? await gitText(checkout, sha, tree, variablesPath) : '';
        if (variables) packageFacts.push(gitBlobFact(variables, sha, variablesPath, 'android-inspector'));
        const facts = androidFacts(gradle, variables);
        nativeFacts.android = { ...facts, tasks: androidTasks(facts) };
      }
      const iosRoot = `${at(packageRoot, 'ios')}/`;
      const pbxPath = names.find(file => file.startsWith(iosRoot) && file.endsWith('.xcodeproj/project.pbxproj'));
      if (pbxPath) {
        const pbx = await gitText(checkout, sha, tree, pbxPath, { maxBytes: 4 * 1024 * 1024 });
        packageFacts.push(gitBlobFact(pbx, sha, pbxPath, 'ios-inspector'));
        const iosFiles = names.filter(file => file.startsWith(iosRoot)).map(file => packageRoot === '.' ? file : file.slice(packageRoot.length + 1));
        const container = [/^(ios\/(?:App\/)?[^/]+\.xcworkspace)\//, /^(ios\/(?:App\/)?[^/]+\.xcodeproj)\//]
          .map(pattern => iosFiles.map(file => pattern.exec(file)?.[1]).find(found => found && !/\/Pods\./.test(found))).find(Boolean) ?? null;
        nativeFacts.ios = { ...iosFacts(pbx, iosFiles), container };
      }
    }
    // The project's own contract (or a start script) says how it runs on the web; Vite apps often only have "dev".
    const contractPath = at(packageRoot, '.mobile-runner.json');
    let contract = null;
    if (tree.files.has(contractPath)) {
      try {
        const { parseProjectContract } = await import('./project-contract.mjs');
        const { declaredPlatforms } = await import('../domain/project-run.mjs');
        const document = parseProjectContract(await gitText(checkout, sha, tree, contractPath, { maxBytes: 256 * 1024 }));
        contract = { platforms: declaredPlatforms(document), ...(document.install ? { install: document.install } : {}), ...(document.variants ? { variants: Object.keys(document.variants) } : {}),
          environments: Object.fromEntries(Object.entries(document.environments).map(([id, environment]) => [id, { name: environment.name ?? id }])) };
      } catch (error) {
        const { contractProblemText } = await import('./project-contract.mjs');
        contract = { invalid: error.details ? contractProblemText(error.details) : 'PROJECT_CONTRACT_INVALID' };
      }
    }
    if (tree.files.has(angularPath)) {
      const source = await gitText(checkout, sha, tree, angularPath);
      const angular = parseJson(source);
      packageFacts.push(gitBlobFact(source, sha, angularPath, 'angular-inspector'));
      requireCondition(angular?.projects && typeof angular.projects === 'object' && !Array.isArray(angular.projects), 'INSPECTION_INVALID');
      for (const [name, project] of Object.entries(angular.projects)) {
        if (!projectName.test(name) || !project || typeof project !== 'object') { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
        const serve = targetOf(project, 'serve'); const build = targetOf(project, 'build');
        if (project.projectType === 'library' || (!serve && !build)) continue;
        const declaredRoot = project.root ?? '.';
        if (!validRoot(declaredRoot)) { issues.push({ code: 'INSPECTION_INVALID', packageRoot }); continue; }
        const projectRoot = declaredRoot === '' || declaredRoot === '.' ? packageRoot : at(packageRoot, declaredRoot);
        if (projectRoot !== '.' && !names.some(file => file.startsWith(`${projectRoot}/`))) {
          issues.push({ code: 'APP_ROOT_MISSING', packageRoot, projectRoot }); continue;
        }
        const native = Boolean(capacitorPath);
        apps.push({ name, packageName: pkg.name, packageRoot, projectRoot, kind: 'angular',
          targets: { serve: Boolean(serve), build: Boolean(build) },
          // Build configurations name the project's own environments (development, staging, production…).
          angularConfigurations: Object.keys(build?.configurations ?? {}).filter(key => /^[A-Za-z0-9_.-]{1,60}$/.test(key)).slice(0, 20),
          packageManager, lockfiles, nodeEngine,
          capabilities: {
            web: serve && build ? 'STRUCTURE_VERIFIED' : 'NEEDS_REVIEW',
            android: native && tree.files.has(at(packageRoot, 'android/app/build.gradle')) ? 'STRUCTURE_VERIFIED' : 'UNVERIFIED',
            ios: native && names.some(file => file.startsWith(`${at(packageRoot, 'ios')}/`) && file.endsWith('.xcodeproj/project.pbxproj')) ? 'STRUCTURE_VERIFIED' : 'UNVERIFIED',
          }, ...(nativeFacts ? { native: nativeFacts } : {}), ...(contract ? { contract } : {}), evidence: packageFacts });
      }
    } else if (tree.files.has(ionicPath) || capacitorPath) {
      if (tree.files.has(ionicPath)) {
        const source = await gitText(checkout, sha, tree, ionicPath);
        packageFacts.push(gitBlobFact(source, sha, ionicPath, 'ionic-inspector'));
        parseJson(source);
      }
      const declaresWeb = Boolean(contract?.platforms?.includes('web'));
      const serve = typeof pkg.scripts?.start === 'string' || declaresWeb;
      const build = typeof pkg.scripts?.build === 'string';
      apps.push({ name: pkg.name, packageName: pkg.name, packageRoot, projectRoot: packageRoot,
        kind: 'ionic', targets: { serve, build },
        packageManager, lockfiles, nodeEngine,
        capabilities: { web: serve && build ? 'STRUCTURE_VERIFIED' : 'NEEDS_REVIEW',
          android: capacitorPath && tree.files.has(at(packageRoot, 'android/app/build.gradle')) ? 'STRUCTURE_VERIFIED' : 'UNVERIFIED',
          ios: capacitorPath && names.some(file => file.startsWith(`${at(packageRoot, 'ios')}/`) && file.endsWith('.xcodeproj/project.pbxproj')) ? 'STRUCTURE_VERIFIED' : 'UNVERIFIED' },
        ...(nativeFacts ? { native: nativeFacts } : {}), ...(contract ? { contract } : {}), evidence: packageFacts });
    }
    facts.push(...packageFacts);
  }
  if (tree.submodules.length) issues.push({ code: 'SUBMODULE_UNVERIFIED', paths: tree.submodules });
  if (tree.files.has('.gitattributes')) {
    const attributes = await gitText(checkout, sha, tree, '.gitattributes', { maxBytes: 64 * 1024 });
    facts.push(gitBlobFact(attributes, sha, '.gitattributes', 'git-inspector'));
    if (/\bfilter=lfs\b/.test(attributes)) issues.push({ code: 'LFS_UNVERIFIED' });
  }
  for (const app of apps) {
    const { manager, berry, lockfile } = installSpec(packageLayout, app.packageRoot);
    app.install = { manager, command: app.contract?.install ? `npm run ${app.contract.install}` : commandText(installCommand({ manager, berry, locked: Boolean(lockfile) })), custom: Boolean(app.contract?.install) };
  }
  let codemagic = null;
  if (tree.files.has('codemagic.yaml')) {
    const source = await gitText(checkout, sha, tree, 'codemagic.yaml', { maxBytes: 256 * 1024 });
    facts.push(gitBlobFact(source, sha, 'codemagic.yaml', 'workflow-inspector'));
    codemagic = inspectCodemagic(source);
    if (codemagic.status === 'unsupported') issues.push({ code: codemagic.code, fields: codemagic.fields });
  }
  const projects = [...new Set(apps.map(app => app.packageRoot))].sort().map(root => ({
    root,
    packageManager: apps.find(app => app.packageRoot === root).packageManager,
    apps: apps.filter(app => app.packageRoot === root).map(app => ({
      name: app.name, kind: app.kind, root: app.projectRoot, capabilities: app.capabilities, ...(app.native ? { native: app.native } : {}),
      evidence: app.evidence.map(fact => ({ path: fact.relativePath, sha256: fact.observed })),
    })),
  }));
  const sourceGraph = {
    connection: { kind: 'local-git', credentialState: 'NOT_INSPECTED' },
    repository: { sha, projects },
  };
  return { schemaVersion: 1, inspectorVersion: 1, repoSha: sha, apps, facts, issues, codemagic, packageLayout, sourceGraph,
    limits: { maxPackages: 32, scriptsExecuted: false, sourceOnly: true } };
}
