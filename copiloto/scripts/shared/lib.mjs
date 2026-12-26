import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const canonical = location => { try { return realpathSync(location); } catch { return path.resolve(location); } };

/** True when this module is the script node ran, also when the plugin folder is reached through a symlink. */
export const isMain = (/** @type {string} */ url) => Boolean(process.argv[1]) && canonical(fileURLToPath(url)) === canonical(process.argv[1]);

/** What the Runner wrote next to the plugin when it copied it: the data folder, the Node and the claude binary it uses. */
export function runnerConfig(root = pluginRoot) {
  try { return JSON.parse(readFileSync(path.join(root, 'runner.json'), 'utf8')); } catch { return {}; }
}

export const dataDirOf = (config = runnerConfig(), env = process.env) => canonical(env.MR_DATA_DIR || config.dataDir || path.join(os.homedir(), '.mobile-runner'));

export const workDirOf = (dataDir, folder) => path.join(dataDir, 'copiloto', 'work', createHash('sha256').update(canonical(folder)).digest('hex').slice(0, 16));

/** The project root, so the plan survives a `cd` into a subfolder: the folder Claude Code opened, else the git root, else the folder itself. */
export function projetoDe(cwd, env = process.env) {
  if (env.CLAUDE_PROJECT_DIR) return env.CLAUDE_PROJECT_DIR;
  // The nearest folder with .git (a folder, or a file in a worktree): no git process, so a slow machine never moves the plan.
  for (let folder = path.resolve(cwd); ; folder = path.dirname(folder)) {
    if (existsSync(path.join(folder, '.git'))) return folder;
    if (path.dirname(folder) === folder) return cwd;
  }
}

/** The command that runs one of the plugin's scripts with the Node the Runner uses, quoted for a shell. */
export const comandoDe = (script, config = runnerConfig()) => `"${config.node || 'node'}" "${path.join(pluginRoot, 'scripts', script)}"`;
