import path from 'node:path';
import yaml from 'js-yaml';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { gitBlobFact } from '../../../source/infrastructure/evidence/source-evidence.mjs';
import { validPattern, workspaceMatch, workspacePatterns } from '../../domain/workspace-patterns.mjs';
import { gitText, gitTree } from './git.mjs';

const { posix } = path;
const MAX_PACKAGES = 32;
const LOCKFILES = { 'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'pnpm-lock.yaml': 'pnpm', 'yarn.lock': 'yarn', 'bun.lock': 'bun' };
const PACKAGE_MANAGER = /^(npm|pnpm|yarn|bun)@\d+(?:\.\d+){0,2}(?:[-+][A-Za-z0-9.-]+)?$/;
const at = (root, filename) => root === '.' ? filename : `${root}/${filename}`;
const managerOfLock = name => LOCKFILES[posix.basename(name)];
const declaredManager = value => typeof value === 'string' && PACKAGE_MANAGER.test(value) ? value.split('@')[0] : null;

function parsed(read) {
  try { return read(); }
  catch { throw new RunnerError('INSPECTION_INVALID'); }
}

/** A package.json with the workspace it declares, there (npm, yarn) or in pnpm-workspace.yaml. */
async function readEntry(packagePath, { checkout, sha, tree }) {
  const source = await gitText(checkout, sha, tree, packagePath);
  const pkg = parsed(() => JSON.parse(source));
  requireCondition(pkg && typeof pkg === 'object' && !Array.isArray(pkg), 'INSPECTION_INVALID');
  const pnpmWorkspace = at(posix.dirname(packagePath), 'pnpm-workspace.yaml');
  let { workspaces } = pkg;
  if (workspaces === undefined && tree.files.has(pnpmWorkspace)) {
    const settings = await gitText(checkout, sha, tree, pnpmWorkspace).catch(() => { throw new RunnerError('INSPECTION_INVALID'); });
    // Without "packages" the file only holds pnpm settings: the project is not a workspace.
    workspaces = parsed(() => yaml.load(settings)?.packages);
  }
  return { pkg, packagePath, workspaces, evidence: gitBlobFact(source, sha, packagePath, 'workspace-inspector') };
}

/** The folders above that declare a workspace, nearest first. */
function workspacesAbove(root, entries) {
  const above = [];
  for (let folder = root; folder !== '.';) {
    folder = posix.dirname(folder);
    if (entries.get(folder)?.workspaces !== undefined) above.push(folder);
  }
  return above;
}

/** The workspace this package belongs to, when the nearest one above has a pattern for it. */
function workspaceOf(root, entries, flag) {
  const above = workspacesAbove(root, entries);
  if (!above.length) return null;
  const [nearest] = above, patterns = workspacePatterns(entries.get(nearest).workspaces);
  const supported = patterns?.every(validPattern);
  if (!supported) flag('WORKSPACE_PATTERN_UNSUPPORTED');
  if (above.length > 1) flag('NESTED_WORKSPACE_REVIEW_REQUIRED');
  const pattern = supported ? patterns.find(item => workspaceMatch(item, posix.relative(nearest, root))) : undefined;
  return pattern === undefined ? null : { root: nearest, pattern, entry: entries.get(nearest) };
}

/** The package manager, from what the package or its workspace declares, else from the only kind of lockfile there is. */
function managerOf({ own, workspace, lockfiles }, flag) {
  const lockManagers = [...new Set(lockfiles.map(managerOfLock))];
  const local = declaredManager(own), parent = declaredManager(workspace);
  const manager = local ?? parent ?? (lockManagers.length === 1 ? lockManagers[0] : null);
  if ((own !== undefined && !local) || (workspace !== undefined && !parent)) flag('PACKAGE_MANAGER_UNKNOWN');
  if (lockfiles.length > 1) flag('MULTIPLE_LOCKFILES');
  if ((local && parent && local !== parent) || (manager && lockManagers.some(value => value !== manager))) flag('PACKAGE_MANAGER_CONFLICT');
  if (!manager) flag('PACKAGE_MANAGER_UNVERIFIED');
  return { manager, spec: [own, workspace].find(value => typeof value === 'string' && value.startsWith(`${manager}@`)) ?? null };
}

function inspectEntry(root, entry, entries, tree) {
  const issues = [], flag = code => issues.push(code);
  if (entry.workspaces !== undefined && !workspacePatterns(entry.workspaces)?.every(validPattern)) flag('WORKSPACE_PATTERN_UNSUPPORTED');
  const workspace = workspaceOf(root, entries, flag);
  const lockfiles = [root, ...(workspace ? [workspace.root] : [])].flatMap(folder => Object.keys(LOCKFILES).map(name => at(folder, name))).filter(name => tree.files.has(name));
  const { manager, spec } = managerOf({ own: entry.pkg.packageManager, workspace: workspace?.entry.pkg.packageManager, lockfiles }, flag);
  const yarnBerry = manager === 'yarn' && (spec ? Number(spec.slice('yarn@'.length).split('.')[0]) >= 2 : tree.files.has(at(workspace?.root ?? root, '.yarnrc.yml')));
  const reviewRequired = issues.some(code => code !== 'PACKAGE_MANAGER_UNVERIFIED');
  return { root, packagePath: entry.packagePath, packageName: typeof entry.pkg.name === 'string' ? entry.pkg.name : null,
    workspaceRoot: workspace?.root ?? null, workspacePattern: workspace?.pattern ?? null, packageManager: manager, packageManagerSpec: spec, yarnBerry, lockfiles,
    lockEvidence: lockfiles.map(name => ({ path: name, blobSha: tree.files.get(name).blobSha })),
    status: reviewRequired ? 'NEEDS_REVIEW' : workspace ? 'WORKSPACE' : 'STANDALONE',
    issues, evidence: [entry.evidence, ...(workspace ? [workspace.entry.evidence] : [])] };
}

/** The packages of a commit and the workspaces that join them. Never loads dependencies or runs the project's scripts. */
export async function inspectPackageLayout({ checkout, sha, tree: suppliedTree } = {}) {
  const tree = suppliedTree ?? await gitTree(checkout, sha);
  const packagePaths = [...tree.files.keys()].filter(name => posix.basename(name) === 'package.json')
    .sort((left, right) => left === 'package.json' ? -1 : right === 'package.json' ? 1 : left.localeCompare(right, 'en'));
  requireCondition(packagePaths.length <= MAX_PACKAGES, 'INSPECTION_LIMIT');
  const entries = new Map();
  for (const packagePath of packagePaths) entries.set(posix.dirname(packagePath), await readEntry(packagePath, { checkout, sha, tree }));
  const projects = [...entries].map(([root, entry]) => inspectEntry(root, entry, entries, tree));
  return { schemaVersion: 1, inspectorVersion: 1, repoSha: sha,
    driver: { id: 'npm-workspace-layout', version: 1, supportedPatterns: ['literal', 'single-final-star'] },
    projects, issues: projects.flatMap(({ root, issues }) => issues.map(code => ({ code, packageRoot: root }))),
    limits: { maxPackages: MAX_PACKAGES, scriptsExecuted: false, sourceOnly: true } };
}
