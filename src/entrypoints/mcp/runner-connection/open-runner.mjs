// @ts-check
import { access, readFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { agentSocketPath } from '../../../contexts/agents/infrastructure/agent-socket.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { APP_PATH_FILE } from '../../../shared/files/paths/paths.constants.mjs';
import { spawn } from '../../../shared/process/execution/child/child.mjs';
import { resolveBinary } from '../../../shared/process/execution/binary/resolve-binary.mjs';
import { ToolError } from '../server/calls/tool-error.mjs';
import { LAUNCH_DEADLINE_MS, LAUNCH_POLL_MS, APP_NAME } from './open-runner.constants.mjs';

/** The app opens with the same data folder the agent was configured with, so both talk through the same socket. */
export const openArguments = (bundle, env = process.env) => ['-g', ...(env.MR_DATA_DIR ? ['--env', `MR_DATA_DIR=${env.MR_DATA_DIR}`] : []), bundle];
/** Windows and Linux: the program the app wrote down when it configured the agent. Never opened there, or moved since, the person opens it. */
async function openProgram(root) {
  const program = (await readFile(path.join(root, APP_PATH_FILE), 'utf8').catch(() => '')).trim();
  if (!path.isAbsolute(program) || !await access(program).then(() => true, () => false)) throw new ToolError('RUNNER_NOT_OPEN');
  const { ELECTRON_RUN_AS_NODE: _node, ...env } = process.env;
  await new Promise((resolve, reject) => {
    const child = spawn(program, [], { detached: true, shell: false, stdio: 'ignore', env });
    child.once('error', () => reject(new ToolError('RUNNER_DID_NOT_START')));
    child.once('spawn', () => { child.unref(); resolve(undefined); });
  });
}
/** Opens the installed app in the background; the app's single-instance lock keeps it from starting a second core. */
export async function openApp(appsDir = process.env.MR_APPS_DIR, platform = process.platform, root = dataDir) {
  if (platform !== 'darwin') return openProgram(root);
  // Where the installer put it (install.json), then the two folders it can choose.
  const installed = appsDir ? null : await readFile(path.join(dataDir, 'install.json'), 'utf8').then(text => JSON.parse(text).appPath, () => null);
  const candidates = appsDir ? [path.join(appsDir, APP_NAME)]
    : [...(typeof installed === 'string' ? [installed] : []), path.join('/Applications', APP_NAME), path.join(os.homedir(), 'Applications', APP_NAME)];
  let bundle = null;
  for (const candidate of candidates) if (await access(candidate).then(() => true, () => false)) { bundle = candidate; break; }
  const open = await resolveBinary('open').catch(() => null);
  if (!open || !bundle) throw new ToolError('RUNNER_NOT_INSTALLED');
  const code = await new Promise(resolve => { const child = spawn(open, openArguments(bundle), { shell: false, stdio: 'ignore' }); child.on('error', () => resolve(1)); child.on('exit', resolve); });
  if (code !== 0) throw new ToolError('RUNNER_DID_NOT_START');
}
/** @param {string} root @param {{ deadlineMs?: number, pollMs?: number }} [options] */
export async function waitForRunner(root, { deadlineMs = LAUNCH_DEADLINE_MS, pollMs = LAUNCH_POLL_MS } = {}) {
  const listening = () => new Promise(resolve => { const probe = net.createConnection(agentSocketPath(root)); probe.once('connect', () => { probe.destroy(); resolve(true); }); probe.once('error', () => resolve(false)); });
  for (const end = Date.now() + deadlineMs; ; await new Promise(resolve => setTimeout(resolve, pollMs))) {
    if (await listening()) return;
    if (Date.now() >= end) throw new ToolError('RUNNER_DID_NOT_START');
  }
}
