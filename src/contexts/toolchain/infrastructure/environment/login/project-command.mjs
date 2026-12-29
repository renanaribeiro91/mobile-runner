import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { inside } from '../../../../../shared/files/paths/owned-paths.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { GUI_PATH_DIRS } from '../tools/tool-search.mjs';
import { managedBinDirs, managedCocoaPodsBin } from '../tools/toolchains.mjs';

// Custom run profiles never go through a shell: known launchers use the project's
// resolved Node; anything else must be a script file inside the staged workspace.
export async function resolveCommand(command, { work, nodePath, npmCliPath, cliPath }) {
  requireCondition(Array.isArray(command) && command.length > 0 && command.length <= 64 &&
    command.every(arg => typeof arg === 'string' && arg.length > 0 && arg.length <= 1024 && !arg.includes('\0')), 'COMMAND_INVALID');
  const [head, ...rest] = command;
  if (head === 'node') return { file: nodePath, args: rest };
  if (head === 'ng') return { file: nodePath, args: [await cliPath(), ...rest] };
  if (head === 'npm' || head === 'npx') {
    requireCondition(typeof npmCliPath === 'string' && path.isAbsolute(npmCliPath), 'NODE_RUNTIME_MISSING');
    return { file: nodePath, args: [head === 'npm' ? npmCliPath : path.join(path.dirname(npmCliPath), 'npx-cli.js'), ...rest] };
  }
  requireCondition(!path.isAbsolute(head) && !head.split(/[\\/]/).includes('..'), 'COMMAND_INVALID');
  // A bare program name (python3, bash, make, yarn...) comes from PATH, then from what the Runner installed; a path is a project file.
  if (!/[\\/]/.test(head)) return { file: await resolveBinary(head, { extraDirs: [managedCocoaPodsBin, ...GUI_PATH_DIRS] }).catch(() => resolveBinary(head, { extraDirs: managedBinDirs })), args: rest };
  const script = await realpath(path.join(work, head)).catch(() => { throw new RunnerError('COMMAND_INVALID'); });
  requireCondition(inside(work, script), 'COMMAND_INVALID');
  return { file: script, args: rest };
}

/** The folder every session path is shortened against, so a log reads the same wherever the package manager linked a file. */
export const sessionWorkspace = sessionRoot => path.join(sessionRoot, 'workspace');
