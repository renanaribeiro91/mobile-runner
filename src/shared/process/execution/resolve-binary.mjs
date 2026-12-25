// @ts-check
import { access, constants, readlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../domain/errors/errors.mjs';

const APPLE_GIT = '/usr/bin/git';
const SELECTED_DEVELOPER_DIR = '/var/db/xcode_select_link';
const DEFAULT_DEVELOPER_DIRS = ['/Applications/Xcode.app/Contents/Developer', '/Library/Developer/CommandLineTools'];

/**
 * macOS ships /usr/bin/git as a stub that looks the real git up through xcrun on every call, which makes each one slower.
 * The developer directory in use (what `xcode-select -p` prints) says where it is, and is read here without starting a process:
 * DEVELOPER_DIR, else the one the person selected, else Apple's own order.
 */
export async function appleTool(file, { platform = process.platform, env = process.env, selected = SELECTED_DEVELOPER_DIR, defaults = DEFAULT_DEVELOPER_DIRS } = {}) {
  if (platform !== 'darwin' || file !== APPLE_GIT) return file;
  const chosen = env.DEVELOPER_DIR || await readlink(selected).catch(() => '');
  for (const developer of chosen ? [chosen] : defaults) {
    const real = path.join(developer, 'usr/bin/git');
    if (await access(real, constants.X_OK).then(() => true, () => false)) return real;
  }
  return file;
}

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
      return await appleTool(candidate, { platform, env });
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
