// @ts-check
import net from 'node:net';
import { agentSocketPath } from '../../../contexts/agents/infrastructure/agent-socket.mjs';
import { timeouts } from '../../../shared/domain/timing/ipc-timeouts.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { openApp, waitForRunner } from './open-runner.mjs';
import { ToolError } from '../server/calls/tool-error.mjs';
import { CALL_TIMEOUT_MS } from './runner-caller.constants.mjs';

/** A call waits at least 5 min and as long as the window waits for the same channel. */
export const callTimeout = channel => Math.max(CALL_TIMEOUT_MS, timeouts[channel] ?? 0);
/**
 * One request to the Runner core, no recovery. Rejects with `unreachable` when nothing listens on the socket.
 * @param {string} channel @param {object} payload @param {string} root @param {number} [deadlineMs]
 */
export function connectOnce(channel, payload, root, deadlineMs = callTimeout(channel)) {
  return new Promise((resolve, reject) => {
    const connection = net.createConnection(agentSocketPath(root));
    let buffer = '';
    let connected = false;
    const finish = (/** @type {(value: any) => void} */ settle, /** @type {any} */ value) => { clearTimeout(timer); connection.destroy(); settle(value); };
    // A slow answer from an open Runner is not a closed one: the action may still finish, and repeating it blindly would do it twice.
    const timer = setTimeout(() => finish(reject, new ToolError(connected ? 'CORE_TIMEOUT' : 'RUNNER_NOT_OPEN')), deadlineMs);
    connection.setEncoding('utf8');
    connection.once('connect', () => { connected = true; connection.write(JSON.stringify({ id: 1, channel, payload, ...(channel === 'agents.profile' ? { quiet: true } : {}) }) + '\n'); });
    connection.on('error', (/** @type {any} */ error) => finish(reject, Object.assign(new ToolError('RUNNER_NOT_OPEN'), { unreachable: !connected && (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') })));
    connection.on('close', () => finish(reject, new ToolError('RUNNER_NOT_OPEN')));
    connection.on('data', chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, end));
        if (response.ok) finish(resolve, response.result); else finish(reject, Object.assign(new ToolError(response.error?.code ?? 'RUNNER_IO_FAILURE'), typeof (response.error?.reason ?? response.error?.problem) === 'string' ? { reason: response.error.reason ?? response.error.problem } : {}, typeof response.error?.cause === 'string' ? { cause: response.error.cause } : {}));
      } catch { finish(reject, new ToolError('RUNNER_IO_FAILURE')); }
    });
  });
}
/**
 * Builds the caller: when the Runner is closed it opens the app once (concurrent calls share the launch), waits for the socket and repeats the call.
 * @param {{ connect?: typeof connectOnce, launch?: () => Promise<void>, waitReady?: (root: string) => Promise<void> }} [deps]
 */
export function createRunnerCaller({ connect = connectOnce, launch = openApp, waitReady = waitForRunner } = {}) {
  /** @type {Promise<void> | null} */
  let launching = null;
  const ensureOpen = (/** @type {string} */ root) => launching ??= launch().then(() => waitReady(root)).then(() => { caller.opened += 1; }).finally(() => { launching = null; });
  const caller = Object.assign(async (/** @type {string} */ channel, /** @type {object} */ payload, /** @type {string} */ root = dataDir) => {
    try { return await connect(channel, payload, root); }
    catch (error) {
      if (!/** @type {any} */ (error).unreachable) throw error;
      await ensureOpen(root);
      return connect(channel, payload, root);
    }
  }, { opened: 0 });
  return caller;
}
/** Sends one request to the Runner core and resolves with its result; a closed Runner is opened first. */
export const callRunner = createRunnerCaller();
