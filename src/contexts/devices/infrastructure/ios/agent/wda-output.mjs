// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { LONG_OPERATION_CEILING_MS, createIdleDeadline } from '../../../../../shared/process/execution/idle-deadline.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { iosDeviceFailure } from '../../connection/device-failures.mjs';

/** The address the agent printed when it started listening (`ServerURLHere->http://<address>:<port><-ServerURLHere`). @param {string[]} lines */
export function announcedAddress(lines) {
  for (const line of lines) {
    const found = /ServerURLHere->https?:\/\/(\[[^\]]+\]|[^:/\s]+):\d+/.exec(line)?.[1];
    if (found) return found.replace(/^\[|\]$/g, '');
  }
  return '';
}

const TAIL_LINES = 40;
const SIGNING_LINE = /requires a development team|No Account for Team|No signing certificate|No profiles for|provisioning profile|Failed Registering Bundle Identifier|code ?sign|Communication with Apple failed|no devices? registered|certificate/i;

/** One `xcodebuild` or `xcrun` run: the process (own group, no shell) and the last lines it printed. */
export function runLogged(/** @type {string} */ file, /** @type {string[]} */ args, /** @type {{ cwd?: string, env?: Record<string, string>, timeoutMs?: number, idleMs?: number, ceilingMs?: number, spawnImpl: typeof import('../../../../../shared/process/execution/child.mjs').spawn, registry?: import('./wda-agent.d.mts').ProcessRegistry, onLine?: (line: string) => void }} */ options) {
  const child = options.spawnImpl(file, args, { shell: false, detached: true, cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'] });
  // The group outlives this process only if it is killed: the next start finds it recorded and ends it.
  if (options.registry) { void options.registry.remember(child.pid); child.once('close', () => { void options.registry.forget(child.pid); }); }
  /** @type {string[]} */
  const tail = [];
  let partial = '', chunks = 0;
  /** @type {{ touch(): void, clear(): void } | undefined} */
  let idle;
  const feed = (/** @type {Buffer} */ chunk) => {
    idle?.touch(); chunks++;
    const lines = (partial + chunk.toString('utf8')).split(/\r?\n/);
    partial = lines.pop() ?? '';
    for (const line of lines) { options.onLine?.(line); tail.push(line); if (tail.length > TAIL_LINES) tail.shift(); }
  };
  child.stdout?.on('data', feed); child.stderr?.on('data', feed);
  const done = new Promise(resolve => {
    const kill = () => { void killTree(/** @type {number} */ (child.pid)).catch(() => {}); };
    // A short command has a total limit; a long one (the build) only a limit of silence.
    const timer = options.idleMs ? undefined : setTimeout(kill, options.timeoutMs);
    idle = options.idleMs ? createIdleDeadline(options.idleMs, kill, { ceilingMs: options.ceilingMs ?? LONG_OPERATION_CEILING_MS, onCeiling: kill }) : undefined;
    const stop = () => { clearTimeout(timer); idle?.clear(); };
    child.once('error', () => { stop(); resolve(-1); });
    child.once('close', code => { stop(); resolve(code ?? -1); });
  });
  return { child, tail: () => [...tail, ...(partial ? [partial] : [])], output: () => chunks, done: /** @type {Promise<number>} */ (done) };
}

/** The first line that says what went wrong, without the path of the machine it happened on. @param {string[]} lines */
export function reasonOf(lines) {
  // xcodebuild closes with a banner (`** TEST EXECUTE FAILED **`) that names the step, never the cause: the cause is the line before it.
  // `[MT]` lines are Xcode's own diagnostics (DeviceSupport lookups, run destinations) printed on every run, never the cause.
  const explained = lines.filter(item => item.trim() && !/^\s*\*\*.*\*\*\s*$/.test(item) && !/\[MT\]/.test(item));
  const line = [...explained].reverse().find(item => /error:|fatal|failed|unable|no such|not found|certificate/i.test(item)) ?? explained.at(-1) ?? '';
  return line.replace(/\/[^\s:]+\//g, '').trim().slice(0, 200);
}

/**
 * What a physical iPhone's `xcodebuild` output says went wrong, as a code that tells the person what to do on the phone or in Xcode: Developer Mode off,
 * the developer not trusted yet, the phone locked, or signing that Xcode could not do. Anything else is `fallback` with the line that explains it.
 * @param {string[]} lines @param {'WDA_UNAVAILABLE' | 'WDA_BUILD_FAILED'} fallback
 */
export function deviceFailure(lines, fallback) {
  const text = lines.join('\n');
  const known = iosDeviceFailure({ message: text }, 'NONE');
  if (known.code !== 'NONE') return known;
  const reason = reasonOf(lines);
  return new RunnerError(SIGNING_LINE.test(text) ? 'WDA_SIGNING_FAILED' : fallback, { reason: reason || 'o xcodebuild não disse o motivo' });
}
