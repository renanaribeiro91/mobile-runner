import path from 'node:path';
import { commandText } from '../../../shared/domain/sessions/pipeline.mjs';
import { PACKAGE_MANAGER_VERSIONS, installCommand } from '../../toolchain/domain/install-command.mjs';

const { posix } = path;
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

/** The install command as the person reads it, and whether the project chose it. */
export function installSummary(layout, app) {
  const custom = app.contract?.install, { manager, berry, lockfile } = installSpec(layout, app.packageRoot);
  return { manager, command: custom ? `npm run ${custom}` : commandText(installCommand({ manager, berry, locked: Boolean(lockfile) })), custom: Boolean(custom) };
}
