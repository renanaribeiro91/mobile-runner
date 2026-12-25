import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import net from 'node:net';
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

/** Same address the Runner's MCP server connects to (src/contexts/agents/infrastructure/agent-socket.mjs). */
export function socketPath(dataDir, platform = process.platform, tmp = os.tmpdir()) {
  const hash = createHash('sha256').update(dataDir).digest('hex').slice(0, 12);
  if (platform === 'win32') return `\\\\.\\pipe\\mobile-runner-${hash}`;
  const direct = path.join(dataDir, 'agent.sock');
  return direct.length > 100 ? path.join(tmp, `mobile-runner-${hash}.sock`) : direct;
}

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

export const line = (cause, action) => `Runner Copiloto: ${cause}. ${action}.`;

export const RUNNER_CLOSED = line('o Mobile Runner está fechado', 'Chame runner_status, que abre o Runner, e tente de novo; só peça à pessoa se ainda não abrir');
const RUNNER_SLOW = line('o Runner demorou para responder', 'Tente de novo');

/** One request to the Runner's agent socket. Rejects with `closed: true` only when nothing listens, with `timeout: true` when it listens but is slow. */
export function askRunner(dataDir, channel, payload = {}, timeoutMs = 5000, quiet = false) {
  return new Promise((resolve, reject) => {
    const connection = net.createConnection(socketPath(dataDir));
    let buffer = '';
    const finish = (settle, value) => { clearTimeout(timer); connection.destroy(); settle(value); };
    const timer = setTimeout(() => finish(reject, Object.assign(new Error(RUNNER_SLOW), { timeout: true })), timeoutMs);
    connection.setEncoding('utf8');
    connection.once('connect', () => connection.write(`${JSON.stringify({ id: 1, channel, payload, ...(quiet ? { quiet } : {}) })}\n`));
    connection.once('error', error => finish(reject, ['ECONNREFUSED', 'ENOENT'].includes(error.code) ? Object.assign(new Error(RUNNER_CLOSED), { closed: true }) : error));
    connection.on('data', chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      try {
        const answer = JSON.parse(buffer.slice(0, end));
        if (answer.ok) finish(resolve, answer.result);
        else finish(reject, Object.assign(new Error(answer.error?.code ?? 'RUNNER_IO_FAILURE'), { code: answer.error?.code }));
      } catch { finish(reject, new Error('RUNNER_IO_FAILURE')); }
    });
  });
}

/** 'aberto', 'fechado' (nothing listens) or 'lento' (listens, no answer in time). The session-start probe stays quick. */
export async function runnerEstado(dataDir, timeoutMs = 1500) {
  try { await askRunner(dataDir, 'session.list', {}, timeoutMs, true); return 'aberto'; } catch (error) { return error.closed ? 'fechado' : error.timeout ? 'lento' : 'aberto'; }
}

export const runnerOpen = async dataDir => (await runnerEstado(dataDir)) !== 'fechado';

/** The command that runs one of the plugin's scripts with the Node the Runner uses, quoted for a shell. */
export const comandoDe = (script, config = runnerConfig()) => `"${config.node || 'node'}" "${path.join(pluginRoot, 'scripts', script)}"`;
