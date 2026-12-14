// @ts-check
import { access, constants } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../domain/errors.mjs';

export async function resolveBinary(name, { extraDirs = [], env = process.env, platform = process.platform } = {}) {
  const windows = platform === 'win32';
  const extensions = windows ? (env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';') : [''];
  const candidates = [];
  if (windows && name.toLowerCase() === 'tar') {
    candidates.push(path.join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'));
  }
  for (const directory of [...extraDirs, ...(env.PATH ?? '').split(path.delimiter)]) {
    if (!directory) continue;
    for (const extension of extensions) candidates.push(path.resolve(directory, name + extension));
  }
  for (const candidate of candidates) {
    try {
      await access(candidate, windows ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch { /* Try the next candidate. */ }
  }
  throw new RunnerError('BINARY_NOT_FOUND', { name });
}

/** Node refuses to spawn .bat/.cmd directly on Windows: they go through cmd.exe with the command line quoted once, verbatim. */
export function spawnTarget(file, args, { platform = process.platform, env = process.env } = {}) {
  if (platform !== 'win32' || !/\.(?:bat|cmd)$/i.test(file)) return { file, args, options: {} };
  const parts = [file, ...args];
  requireCondition(parts.every(part => !/["\r\n]/.test(part)), 'COMMAND_INVALID');
  return { file: env.COMSPEC ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${parts.map(part => `"${part}"`).join(' ')}"`], options: { windowsVerbatimArguments: true } };
}
