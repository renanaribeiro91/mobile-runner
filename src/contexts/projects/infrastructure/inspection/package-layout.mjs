import path from 'node:path';
import yaml from 'js-yaml';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors.mjs';
import { gitBlobFact } from '../../../source/infrastructure/source-evidence.mjs';
import { gitText, gitTree } from './git.mjs';

const posix = path.posix;
const at = (root, filename) => root === '.' ? filename : `${root}/${filename}`;
const lockNames = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock'];
const managerOfLock = name => name.endsWith('pnpm-lock.yaml') ? 'pnpm'
  : name.endsWith('yarn.lock') ? 'yarn' : name.endsWith('bun.lock') ? 'bun' : 'npm';
const packageManagerPattern = /^(npm|pnpm|yarn|bun)@\d+(?:\.\d+){0,2}(?:[-+][A-Za-z0-9.-]+)?$/;

function declaredManager(value) {
  return typeof value === 'string' && packageManagerPattern.test(value) ? value.split('@')[0] : null;
}

function workspacePatterns(value) {
  if (!Array.isArray(value) && (value === null || typeof value !== 'object' ||
      Object.keys(value).some(key => key !== 'packages'))) return null;
  const patterns = Array.isArray(value) ? value : value?.packages;
  return Array.isArray(patterns) && patterns.length <= 128 ? patterns : null;
}

// This driver implements only the deterministic subset of npm workspaces:
// literal package roots and a single final '*' segment. Other globs require review.
function validPattern(value) {
  if (typeof value !== 'string' || !value || value.length > 200 ||
      value.startsWith('/') || value.includes('\\') || /[\0!?[\]{}]/.test(value)) return false;
  const segments = value.split('/');
  return segments.every((segment, index) => segment && segment !== '.' && segment !== '..' &&
    (segment === '*' ? index === segments.length - 1 : !segment.includes('*')));
}

function workspaceMatch(pattern, root) {
  if (pattern === root) return true;
  return pattern === '*' ? !root.includes('/')
    : pattern.endsWith('/*') && posix.dirname(root) === pattern.slice(0, -2);
}

function parentPackages(root, entries) {
  const parents = [];
  let ancestor = root;
  while (ancestor !== '.') {
    ancestor = posix.dirname(ancestor);
    if (entries.has(ancestor) && entries.get(ancestor).workspaces !== undefined) parents.push(ancestor);
  }
  return parents;
}

/**
 * Git-SHA-only package/workspace discovery. Never loads dependencies or executes npm scripts.
 * A workspace is supported only when all declared patterns are in the allowlisted subset,
 * and its package root matches. The workspace is declared by package.json (npm, yarn) or pnpm-workspace.yaml.
 */
export async function inspectPackageLayout({ checkout, sha, tree: suppliedTree } = {}) {
  const tree = suppliedTree ?? await gitTree(checkout, sha);
  const packagePaths = [...tree.files.keys()].filter(name => posix.basename(name) === 'package.json')
    .sort((left, right) => left === 'package.json' ? -1 : right === 'package.json' ? 1 : left.localeCompare(right, 'en'));
  requireCondition(packagePaths.length <= 32, 'INSPECTION_LIMIT');
  const entries = new Map();
  for (const packagePath of packagePaths) {
    const source = await gitText(checkout, sha, tree, packagePath);
    let pkg;
    try { pkg = JSON.parse(source); }
    catch { throw new RunnerError('INSPECTION_INVALID'); }
    requireCondition(pkg && typeof pkg === 'object' && !Array.isArray(pkg), 'INSPECTION_INVALID');
    const root = posix.dirname(packagePath);
    const pnpmWorkspace = at(root, 'pnpm-workspace.yaml');
    let workspaces = pkg.workspaces;
    if (workspaces === undefined && tree.files.has(pnpmWorkspace)) {
      // Without "packages" the file only holds pnpm settings: the project is not a workspace.
      try { workspaces = yaml.load(await gitText(checkout, sha, tree, pnpmWorkspace))?.packages; }
      catch { throw new RunnerError('INSPECTION_INVALID'); }
    }
    entries.set(root, { pkg, packagePath, workspaces,
      evidence: gitBlobFact(source, sha, packagePath, 'workspace-inspector') });
  }

  const projects = [], issues = [];
  for (const [root, entry] of entries) {
    const projectIssues = [];
    const flag = code => { projectIssues.push(code); issues.push({ code, packageRoot: root }); };
    const ownPatterns = entry.workspaces === undefined ? null : workspacePatterns(entry.workspaces);
    if (entry.workspaces !== undefined &&
        (!ownPatterns || ownPatterns.some(pattern => !validPattern(pattern)))) flag('WORKSPACE_PATTERN_UNSUPPORTED');

    let workspaceRoot = null, matchedPattern = null, workspaceEntry = null;
    const parents = parentPackages(root, entries);
    if (parents.length) {
      const parent = parents[0];
      const owner = entries.get(parent);
      const patterns = workspacePatterns(owner.workspaces);
      const relative = posix.relative(parent, root);
      if (patterns?.every(validPattern)) {
        matchedPattern = patterns.find(pattern => workspaceMatch(pattern, relative)) ?? null;
        if (matchedPattern) {
          workspaceRoot = parent;
          workspaceEntry = owner;
        }
      } else flag('WORKSPACE_PATTERN_UNSUPPORTED');
      if (parents.length > 1) flag('NESTED_WORKSPACE_REVIEW_REQUIRED');
    }

    const roots = workspaceRoot === null ? [root] : [root, workspaceRoot];
    const lockfiles = roots.flatMap(candidate => lockNames.map(name => at(candidate, name)))
      .filter(name => tree.files.has(name));
    const lockManagers = [...new Set(lockfiles.map(managerOfLock))];
    const localManager = declaredManager(entry.pkg.packageManager);
    const parentManager = declaredManager(workspaceEntry?.pkg.packageManager);
    const manager = localManager ?? parentManager ?? (lockManagers.length === 1 ? lockManagers[0] : null);

    if (entry.pkg.packageManager !== undefined && !localManager ||
        workspaceEntry?.pkg.packageManager !== undefined && !parentManager) flag('PACKAGE_MANAGER_UNKNOWN');
    if (lockfiles.length > 1) flag('MULTIPLE_LOCKFILES');
    if (localManager && parentManager && localManager !== parentManager ||
        manager && lockManagers.some(value => value !== manager)) flag('PACKAGE_MANAGER_CONFLICT');
    if (!manager) flag('PACKAGE_MANAGER_UNVERIFIED');
    const spec = [entry.pkg.packageManager, workspaceEntry?.pkg.packageManager]
      .find(value => typeof value === 'string' && value.startsWith(`${manager}@`)) ?? null;
    const installRoot = workspaceRoot ?? root;
    const yarnBerry = manager === 'yarn' && (spec ? Number(spec.slice(5).split('.')[0]) >= 2 : tree.files.has(at(installRoot, '.yarnrc.yml')));

    const evidence = [entry.evidence, ...(workspaceEntry ? [workspaceEntry.evidence] : [])];
    const reviewRequired = projectIssues.some(code => code !== 'PACKAGE_MANAGER_UNVERIFIED');
    projects.push({ root, packagePath: entry.packagePath, packageName: typeof entry.pkg.name === 'string' ? entry.pkg.name : null,
      workspaceRoot, workspacePattern: matchedPattern, packageManager: manager, packageManagerSpec: spec, yarnBerry, lockfiles,
      lockEvidence: lockfiles.map(name => ({ path: name, blobSha: tree.files.get(name).blobSha })),
      status: reviewRequired ? 'NEEDS_REVIEW' : workspaceRoot === null ? 'STANDALONE' : 'WORKSPACE',
      issues: projectIssues, evidence });
  }

  return { schemaVersion: 1, inspectorVersion: 1, repoSha: sha,
    driver: { id: 'npm-workspace-layout', version: 1, supportedPatterns: ['literal', 'single-final-star'] },
    projects, issues,
    limits: { maxPackages: 32, scriptsExecuted: false, sourceOnly: true } };
}
