import path from 'node:path';
import { commandText } from '../../../../shared/domain/sessions/pipeline/command-arguments.mjs';
import { installCommand } from '../../../toolchain/domain/install-command.mjs';
import { PACKAGE_MANAGER_VERSIONS } from '../../../toolchain/domain/install-command.constants.mjs';
import { LAYOUT_PROBLEMS } from './package-layout.constants.mjs';

const { posix } = path;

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
