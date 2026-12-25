import { constants } from 'node:fs';
import { access, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exec } from '../../../../shared/process/execution/child.mjs';
import { resolveBinary } from '../../../../shared/process/execution/resolve-binary.mjs';
import { windowsChildEnv } from '../../../../shared/process/execution/windows-env.mjs';
import { EXACT_VERSION } from '../../domain/node-version.mjs';
import { GUI_PATH_DIRS } from '../environment/toolchains.mjs';
import { nodeFiles } from './node-files.mjs';

const isWindows = process.platform === 'win32';
// A runtime just copied is scanned on its first run (2.4 s measured with Gatekeeper, 0.02 s after): the limit is
// only a guard against a hung binary, never the wait, so a slow scan cannot fall through to the host Node.
const PROBE_LIMIT_MS = 30000;
const SYSTEM_PROBE_LIMIT_MS = 5000;

const versionOf = async (nodePath, env, timeout) => (await exec(nodePath, ['--version'], { timeout, env: { ...windowsChildEnv(), PATH: env.PATH ?? '' } })).stdout.trim();

/** The Runner's own runtimes first, then the version managers a person may use. */
function managerFolders(runtimeDir, env) {
  const home = env.HOME ?? os.homedir();
  return [
    [runtimeDir, version => `v${version}`],
    ...(env.FNM_DIR ? [[path.join(env.FNM_DIR, 'node-versions'), version => path.join(`v${version}`, 'installation')]] : []),
    // GUI launches (Finder/Dock) do not inherit NVM_DIR from the shell profile.
    [path.join(env.NVM_DIR || path.join(home, '.nvm'), 'versions', 'node'), version => `v${version}`],
    [path.join(home, '.volta', 'tools', 'image', 'node'), version => version],
  ];
}

/** A Node installed by IT (pkg/msi/brew) is on PATH and in no version manager's folder. Apps opened from the Dock get a minimal PATH: also look where installers and Homebrew put it. */
const systemNode = env => resolveBinary('node', { env }).catch(() => resolveBinary('node', { env: { PATH: '' }, extraDirs: GUI_PATH_DIRS })).then(realpath, () => null);

async function versionsIn(dir) {
  try { return (await readdir(dir)).filter(name => EXACT_VERSION.test(name)); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return []; throw error; }
}

/** Every Node on this machine: the versions found and how to open one. */
export async function installedNodes(runtimeDir, env) {
  const folders = managerFolders(runtimeDir, env), system = await systemNode(env);
  if (system) {
    const root = isWindows ? path.dirname(system) : path.dirname(path.dirname(system));
    folders.push([path.dirname(root), () => path.basename(root)]);
  }
  const names = (await Promise.all(folders.map(([dir]) => versionsIn(dir)))).flat();
  if (system) names.push(await versionOf(system, env, SYSTEM_PROBE_LIMIT_MS).catch(() => ''));
  const versions = [...new Set(names.filter(name => EXACT_VERSION.test(name)).map(name => name.replace(/^v/, '')))];

  /** A runtime counts only when its files exist and it answers with the expected version. */
  async function open(version) {
    for (const [dir, folderOf] of folders) {
      const files = nodeFiles(path.join(dir, folderOf(version)));
      try {
        await access(files.nodePath, isWindows ? constants.F_OK : constants.X_OK);
        await access(files.npmCliPath);
        if (await versionOf(files.nodePath, env, PROBE_LIMIT_MS) === `v${version}`) return { version, ...files };
      } catch { /* Try another installed runtime. */ }
    }
    return null;
  }

  return { versions, open,
    async first(candidates) {
      for (const version of candidates) {
        const runtime = await open(version);
        if (runtime) return runtime;
      }
      return null;
    } };
}
