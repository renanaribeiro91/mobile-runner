import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { angularCliPath } from '../../../toolchain/infrastructure/web/angular-cli.mjs';
import { resolveCommand, sessionWorkspace } from '../../../toolchain/infrastructure/environment/project-command.mjs';
import { supervisedCommand } from '../../../../shared/process/execution/supervised-command.mjs';
import { privateDirectory } from '../../../../shared/files/owned-paths.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';

// A step may take as long as it writes output; this much silence means it is stuck (never less than the old total limit of 30 minutes).
const STEP_IDLE_MS = 30 * 60 * 1000;

const stepLabel = argv => {
  const shown = [];
  for (const arg of argv) { if (arg.length > 40 || /\s/.test(arg)) return [...shown, '…'].join(' '); shown.push(arg); }
  return shown.join(' ');
};

/** The project's own steps before its start, in order, in the session copy; the first failure stops the rest. */
export async function runProjectSteps({ steps, workspace, sessionRoot, node, env, signal, log }) {
  if (!steps?.length) return;
  const home = await privateDirectory(sessionRoot, 'tool-home'), tmp = await privateDirectory(sessionRoot, 'tmp');
  const stepEnv = { ...windowsChildEnv(), USERPROFILE: home, PATH: [path.dirname(node.nodePath), process.env.PATH ?? ''].join(path.delimiter), HOME: home, TMPDIR: tmp, TEMP: tmp, TMP: tmp, CI: 'true', ...env };
  for (const [index, argv] of steps.entries()) {
    signal?.throwIfAborted();
    const position = `${index + 1} de ${steps.length}`;
    await log('info', 'PROJECT_STEP', `Passo ${position}: ${stepLabel(argv)}`);
    const command = await resolveCommand(argv, { work: workspace, nodePath: node.nodePath, npmCliPath: node.npmCliPath,
      cliPath: () => angularCliPath(workspace, sessionRoot) });
    try {
      await supervisedCommand({ nodePath: node.nodePath, file: command.file, args: command.args, cwd: workspace, workspaceRoot: sessionWorkspace(sessionRoot), env: stepEnv, signal, idleMs: STEP_IDLE_MS,
        onEvent: event => event.lines ? log(event.severity, event.code, event.lines, { channel: 'build', ts: event.ts, source: `Passo ${position}: ${stepLabel(argv)}`, ...(event.count > 1 ? { count: event.count } : {}) }) : undefined });
    } catch (error) {
      if (signal?.aborted) throw error;
      await log('error', 'PROJECT_STEP_FAILED', `O passo ${position} falhou${error.details?.exitCode != null ? ` (saída ${error.details.exitCode})` : ''}: ${stepLabel(argv)}`);
      throw new RunnerError(error.code ?? 'STEP_PROCESS_FAILED', { ...error.details, step: index + 1 });
    }
  }
}
