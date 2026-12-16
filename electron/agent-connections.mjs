// @ts-check
import { execFile } from '../src/infrastructure/process/child.mjs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GUI_PATH_DIRS } from '../src/infrastructure/adapters/angular-mfe-web.mjs';
import { RunnerError } from '../src/domain/errors.mjs';
import { resolveBinary, spawnTarget } from '../src/infrastructure/process/resolve-binary.mjs';

const exec = promisify(execFile);
const NAME = 'mobile-runner';

export const agents = ['claude'];
export const agentInstallUrls = { claude: 'https://docs.claude.com/en/docs/claude-code/setup' };

export const agentDirs = (/** @type {NodeJS.ProcessEnv} */ env = process.env) => [...GUI_PATH_DIRS, path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.npm-global/bin'), ...(env.APPDATA ? [path.join(env.APPDATA, 'npm')] : [])];

/** npm installs the claude CLI on Windows as a .cmd, which only cmd.exe can run. */
export const runAgent = (/** @type {string} */ file, /** @type {string[]} */ args, /** @type {number} */ timeout) => {
  const target = spawnTarget(file, args);
  return exec(target.file, target.args, { timeout, shell: false, maxBuffer: 1024 * 1024, ...target.options });
};

/**
 * @param {'claude'} _agent @param {{ command: string, args: string[], env: Record<string, string> }} target
 */
export function agentArguments(_agent, { command, args, env }) {
  const pairs = Object.entries(env).map(([key, value]) => `${key}=${value}`);
  return {
    add: ['mcp', 'add', '--scope', 'user', NAME, ...pairs.flatMap(pair => ['-e', pair]), '--', command, ...args],
    remove: ['mcp', 'remove', '--scope', 'user', NAME], get: ['mcp', 'get', NAME] };
}

function configured(stdout) {
  const field = label => new RegExp(`^\\s*${label}:\\s*(.*)$`, 'm').exec(stdout)?.[1]?.trim();
  const env = Object.fromEntries([...stdout.matchAll(/^\s{4}([A-Z_][A-Z0-9_]*)=(.*)$/gm)].map(match => [match[1], match[2].trim()]));
  return { command: field('Command'), args: (field('Args') ?? '').split(' ').filter(Boolean), env };
}

/**
 * @param {'claude'} _agent @param {string} stdout @param {{ command: string, args: string[], env: Record<string, string> }} target
 */
export function connectionState(_agent, stdout, target) {
  let found;
  try { found = configured(stdout); } catch { return 'outdated'; }
  const same = found.command === target.command && found.args.join(' ') === target.args.join(' ') && found.env.MR_DATA_DIR === target.env.MR_DATA_DIR;
  return same ? 'connected' : 'outdated';
}

/** @param {{ target: { command: string, args: string[], env: Record<string, string> } | (() => Promise<{ command: string, args: string[], env: Record<string, string> }>), resolve?: typeof resolveBinary, run?: (file: string, args: string[], timeout: number) => Promise<{ stdout: string }> }} options */
export function createAgentConnections({ target: targetOrLoader, resolve = resolveBinary, run = runAgent }) {
  const target = async () => typeof targetOrLoader === 'function' ? targetOrLoader() : targetOrLoader;
  const binary = async (/** @type {string} */ agent) => {
    try { return await resolve(agent, { extraDirs: agentDirs() }); } catch { return null; }
  };

  async function stateOf(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) return { agent, state: 'not-installed', installUrl: agentInstallUrls[agent] };
    try { return { agent, state: connectionState(agent, (await run(file, agentArguments(agent, await target()).get, 20000)).stdout, await target()) }; }
    // A check that ran out of time says nothing about the connection.
    catch (error) { return { agent, state: /** @type {{ killed?: boolean }} */ (error)?.killed ? 'unknown' : 'not-connected' }; }
  }

  const status = async () => ({ agents: await Promise.all(agents.map(agent => stateOf(/** @type {'claude'} */ (agent)))) });

  async function connect(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) throw new RunnerError('AGENT_NOT_INSTALLED');
    const commands = agentArguments(agent, await target());
    if ((await stateOf(agent)).state !== 'not-connected') await run(file, commands.remove, 30000).catch(() => { throw new RunnerError('AGENT_DISCONNECT_FAILED'); });
    try { await run(file, commands.add, 30000); } catch { throw new RunnerError('AGENT_CONNECT_FAILED'); }
    return stateOf(agent);
  }

  async function disconnect(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) throw new RunnerError('AGENT_NOT_INSTALLED');
    try { await run(file, agentArguments(agent, await target()).remove, 30000); } catch { throw new RunnerError('AGENT_DISCONNECT_FAILED'); }
    return stateOf(agent);
  }

  async function refresh() {
    await target();
    for (const agent of agents) if ((await stateOf(/** @type {'claude'} */ (agent))).state === 'outdated') await connect(/** @type {'claude'} */ (agent));
  }

  // The claude CLI edits one config file: a startup refresh and a click on Conectar must not interleave remove/add.
  let queue = Promise.resolve();
  /** @param {() => Promise<any>} work */
  const serial = work => { const next = queue.then(work, work); queue = next.then(() => {}, () => {}); return next; };

  return { status, connect: (/** @type {'claude'} */ agent) => serial(() => connect(agent)), disconnect: (/** @type {'claude'} */ agent) => serial(() => disconnect(agent)), refresh: () => serial(refresh) };
}
