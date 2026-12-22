// @ts-check
import { execFile } from '../src/shared/process/child.mjs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { GUI_PATH_DIRS } from '../src/contexts/build/infrastructure/angular-mfe-web.mjs';
import { RunnerError } from '../src/shared/domain/errors.mjs';
import { resolveBinary, spawnTarget } from '../src/shared/process/resolve-binary.mjs';
import { profileEnv } from '../src/contexts/agents/infrastructure/claude-profiles.mjs';

const exec = promisify(execFile);
const NAME = 'mobile-runner';
/** What `claude mcp remove` says when the server was never added in that profile. */
const NOT_CONFIGURED = /no (\S+ )?MCP server (found|named)/i;

export const agents = ['claude'];
export const agentInstallUrls = { claude: 'https://docs.claude.com/en/docs/claude-code/setup' };

export const agentDirs = (/** @type {NodeJS.ProcessEnv} */ env = process.env) => [...GUI_PATH_DIRS, path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.npm-global/bin'), ...(env.APPDATA ? [path.join(env.APPDATA, 'npm')] : [])];

/** npm installs the claude CLI on Windows as a .cmd, which only cmd.exe can run. `profile` is the Claude configuration folder to act on (`null`: the default one). */
export const runAgent = (/** @type {string} */ file, /** @type {string[]} */ args, /** @type {number} */ timeout, /** @type {string | null} */ profile = null) => {
  const target = spawnTarget(file, args);
  return exec(target.file, target.args, { timeout, shell: false, maxBuffer: 1024 * 1024, env: profileEnv(profile), ...target.options });
};

/** One state for every profile: all agree, or the one that needs action wins (`unknown` when a check ran out of time). @param {string[]} states */
export const jointState = states => states.every(state => state === states[0]) ? states[0]
  : states.includes('unknown') ? 'unknown' : states.includes('not-installed') ? 'not-installed' : 'outdated';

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

/** @param {{ target: { command: string, args: string[], env: Record<string, string> } | (() => Promise<{ command: string, args: string[], env: Record<string, string> }>), resolve?: typeof resolveBinary, run?: (file: string, args: string[], timeout: number, profile?: string | null) => Promise<{ stdout: string }>, profiles?: () => Promise<(string | null)[]> }} options */
export function createAgentConnections({ target: targetOrLoader, resolve = resolveBinary, run = runAgent, profiles = async () => [null] }) {
  const target = async () => typeof targetOrLoader === 'function' ? targetOrLoader() : targetOrLoader;
  const binary = async (/** @type {string} */ agent) => {
    try { return await resolve(agent, { extraDirs: agentDirs() }); } catch { return null; }
  };

  /** The connection in each Claude profile that uses the Runner, checked together. */
  async function stateOf(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) return { agent, state: 'not-installed', installUrl: agentInstallUrls[agent] };
    const wanted = await target();
    const states = await Promise.all((await profiles()).map(async profile => {
      try { return connectionState(agent, (await run(file, agentArguments(agent, wanted).get, 20000, profile)).stdout, wanted); }
      // A check that ran out of time says nothing about the connection.
      catch (error) { return /** @type {{ killed?: boolean }} */ (error)?.killed ? 'unknown' : 'not-connected'; }
    }));
    return { agent, state: jointState(states) };
  }

  const status = async () => ({ agents: await Promise.all(agents.map(agent => stateOf(/** @type {'claude'} */ (agent)))) });

  async function connect(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) throw new RunnerError('AGENT_NOT_INSTALLED');
    const commands = agentArguments(agent, await target());
    for (const profile of await profiles()) {
      const present = await run(file, commands.get, 20000, profile).then(() => true, () => false);
      if (present) await run(file, commands.remove, 30000, profile).catch(() => { throw new RunnerError('AGENT_DISCONNECT_FAILED'); });
      try { await run(file, commands.add, 30000, profile); } catch { throw new RunnerError('AGENT_CONNECT_FAILED'); }
    }
    return stateOf(agent);
  }

  async function disconnect(/** @type {'claude'} */ agent) {
    const file = await binary(agent);
    if (!file) throw new RunnerError('AGENT_NOT_INSTALLED');
    const commands = agentArguments(agent, await target());
    for (const profile of await profiles()) {
      // A profile where the Runner was never added has nothing to remove.
      try { await run(file, commands.remove, 30000, profile); } catch (error) { if (!NOT_CONFIGURED.test(`${error?.stderr ?? ''} ${error?.message ?? ''}`)) throw new RunnerError('AGENT_DISCONNECT_FAILED'); }
    }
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
