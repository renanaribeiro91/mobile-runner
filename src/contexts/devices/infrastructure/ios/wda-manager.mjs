// @ts-check
import { spawn } from '../../../../shared/process/child.mjs';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { access, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { killTree } from '../../../../shared/process/kill-tree.mjs';
import { createIdleDeadline, LONG_OPERATION_CEILING_MS } from '../../../../shared/process/idle-deadline.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';
import { installWebDriverAgent, WDA_VERSION } from '../../../toolchain/infrastructure/install/install-webdriveragent.mjs';
import { managedWdaDir } from '../../../toolchain/infrastructure/toolchains.mjs';
import { createWdaClient } from './wda-client.mjs';
import { lanRouteViaTunnel } from '../../../device-route/infrastructure/lan-route.mjs';
import { RELAY_DEVICE_PORT, RELAY_VERSION, relaySource } from '../../../device-route/infrastructure/wda-relay.mjs';
import { childRegistry } from '../../../../shared/process/child-registry.mjs';
import { deviceAvailability, iosDeviceFailure, iosServiceInterrupted } from '../device-failures.mjs';

/** @typedef {{ hardwareUdid: string, arch: string, team: string, bundleId: string, forward: (port: number, announced?: () => string[]) => Promise<{ port: number, failure?: () => any, close: () => Promise<void> }>, stream?: (port: number) => Promise<import('node:net').Socket> }} DeviceTarget */
/** How long an agent that announced its address may stay unreachable before the Mac's network is named as the cause. */
const UNREACHABLE_MS = 20000;
const MISSING_MS = 5000;

/** The address the agent printed when it started listening (`ServerURLHere->http://<address>:<port><-ServerURLHere`). @param {string[]} lines */
export function announcedAddress(lines) {
  for (const line of lines) {
    const found = /ServerURLHere->https?:\/\/(\[[^\]]+\]|[^:/\s]+):\d+/.exec(line)?.[1];
    if (found) return found.replace(/^\[|\]$/g, '');
  }
  return '';
}

/** The build waits while xcodebuild keeps writing; this much silence (never less than the old 20-minute total) means it is stuck, and 60 minutes in all is the ceiling. */
export const BUILD_IDLE_MS = 20 * 60 * 1000;
export const LAUNCH_TIMEOUT_MS = 120 * 1000;
const LAUNCH_CEILING_MS = 10 * 60 * 1000;
const WAIT_MS = 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 30 * 1000;
const RELAUNCH_DELAY_MS = 2000;
/** How many times an agent that closed by itself is reopened at once in one session; past that it waits to be asked, so a broken device never loops. */
const MAX_RESTARTS = 3;
const POLL_MS = 500;
const RUNNER_BUNDLE_ID = 'com.facebook.WebDriverAgentRunner.xctrunner';
const TAIL_LINES = 40;
const SESSION_CLOSE_MS = 3000;
/** How long an agent nobody uses stays on the device: enough for running the session again to take it over, short enough for the phone to be free of it. */
const PARKED_MS = 20 * 1000;
const DEVICE_PORT = 8100;
// WDA's live screen (multipart JPEG); default 25% quality at 10 fps is too blurry and choppy for the session panel.
const DEVICE_MJPEG_PORT = 9100;
const GESTURE_SETTINGS = { animationCoolOffTimeout: 0.1, waitForIdleTimeout: 0 };
// Half size and quality 50: the panel shows the screen at a fraction of its pixels, and taps stay measured on the full size `screen()` reports.
export const SCREEN_SETTINGS = { mjpegServerScreenshotQuality: 50, mjpegServerFramerate: 30, mjpegScalingFactor: 50 };
const SIGNING_LINE = /requires a development team|No Account for Team|No signing certificate|No profiles for|provisioning profile|Failed Registering Bundle Identifier|code ?sign|Communication with Apple failed|no devices? registered|certificate/i;
const REASONS = { building: 'o agente do iOS está sendo compilado pela primeira vez (leva alguns minutos); tente de novo logo', launching: 'o agente do iOS está abrindo no aparelho' };
/** A Simulator's WDA is bound to loopback: left alone it listens on every interface and takes commands from anyone. */
const LOOPBACK = '127.0.0.1';

/** One `xcodebuild` or `xcrun` run: the process (own group, no shell) and the last lines it printed. */
export function runLogged(/** @type {string} */ file, /** @type {string[]} */ args, /** @type {{ cwd?: string, env?: Record<string, string>, timeoutMs?: number, idleMs?: number, ceilingMs?: number, spawnImpl: typeof spawn, registry?: { remember: (pid: number | undefined) => Promise<void>, forget: (pid: number | undefined) => Promise<void> } }} */ options) {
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
    for (const line of lines) { tail.push(line); if (tail.length > TAIL_LINES) tail.shift(); }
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

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => { const { port } = /** @type {import('node:net').AddressInfo} */ (server.address()); server.close(() => resolve(port)); });
  });
}

const builds = new Map();

/** @typedef {{ port: number, failure?: () => any, close: () => Promise<void> }} Forward */
/** @typedef {{ child: import('node:child_process').ChildProcess, done: Promise<number>, client: any, xctestrun: string, forwarded?: Forward, forwardedScreen?: Forward, screenPort: number, relayToken?: string, closeApp?: () => Promise<unknown>, inUse?: () => boolean, parkedMs?: number, timer?: NodeJS.Timeout }} Agent */

/** The agent a session let go of, one per device: the next session on the same device and build takes it over instead of opening another (about two minutes over Wi-Fi). It closes by itself once nobody uses that device's agent. Still recorded in the child registry, so quitting the Runner ends it. */
const parked = /** @type {Map<string, Agent>} */ (new Map());
/** The agents closing now, by device: a new one waits, or the old one's goodbye would close it. */
const closing = /** @type {Map<string, Promise<void>>} */ (new Map());

/** The runner app closes before the xcodebuild that hosts it is killed: killed first, the agent can take SpringBoard down with it. */
async function discard(/** @type {Partial<Agent>} */ agent) {
  await Promise.race([agent.closeApp?.().catch(() => {}), delay(SESSION_CLOSE_MS, undefined, { ref: false })]);
  // The end of the process closes its forwards (`watch`).
  if (agent.child?.pid) { await killTree(agent.child.pid).catch(() => {}); return; }
  await agent.forwarded?.close().catch(() => {}); await agent.forwardedScreen?.close().catch(() => {});
}

function endParked(/** @type {string} */ id) {
  const agent = parked.get(id);
  if (!agent) return closing.get(id);
  parked.delete(id); clearTimeout(agent.timer);
  const ended = discard(agent).finally(() => { if (closing.get(id) === ended) closing.delete(id); });
  closing.set(id, ended);
  return ended;
}

function park(/** @type {string} */ id, /** @type {Agent} */ agent) {
  parked.set(id, agent);
  const look = () => { agent.timer = setTimeout(() => { if (parked.get(id) !== agent) return; if (agent.inUse?.()) look(); else void endParked(id); }, agent.parkedMs ?? PARKED_MS).unref(); };
  look();
}

/** Ends now every agent nobody uses, without waiting its time: the person turned the control off. */
export const releaseIdleAgents = () => Promise.all([...parked].filter(([, agent]) => !agent.inUse?.()).map(([id]) => endParked(id)));

/** Ends every agent left running for the next session. */
export const releaseParkedAgents = () => Promise.all([...new Set([...parked.keys(), ...closing.keys()])].map(id => endParked(id)));

/**
 * Builds, starts and stops the WebDriverAgent that drives one iOS Simulator, or with `device` one physical iPhone (built signed with the person's team and
 * reached through `device.forward(port)`). The build is cached per Xcode (and team, architecture and phone). A ready agent outlives its session for `parkedMs`, for the next one on the same device and build to take over, and longer only while `inUse()` says another session needs it.
 * `ready()` answers with the client when WDA is up, waits up to a minute, and otherwise says in which step it is; after `stop()` it never starts again.
 * `device` may be a function that finds its facts when the agent is first needed (a missing team then fails the agent, not the session).
 * @param {{ udid: string, device?: DeviceTarget | (() => Promise<DeviceTarget>), root?: string, install?: typeof installWebDriverAgent, xcodebuild?: string, xcrun?: string, spawnImpl?: typeof spawn,
 *   clientOf?: typeof createWdaClient, registry?: { remember: (pid: number | undefined) => Promise<void>, forget: (pid: number | undefined) => Promise<void> }, buildIdleMs?: number, launchTimeoutMs?: number, waitMs?: number, retryAfterMs?: number, relaunchDelayMs?: number, now?: () => number, onAutomation?: (udid: string, outcome: 'ok' | 'missing') => void, terminateOnDevice?: (bundleId: string) => Promise<void>,
 *   onNotice?: (severity: 'info' | 'warn', code: string, message: string) => void, maxRestarts?: number, inUse?: () => boolean, parkedMs?: number, viaVpn?: (address: string) => Promise<boolean | null> }} deps
 */
export function createWdaManager({ udid, device: deviceSpec, root = managedWdaDir, install = installWebDriverAgent, xcodebuild, xcrun, spawnImpl = spawn, clientOf = createWdaClient, registry = childRegistry,
  buildIdleMs = BUILD_IDLE_MS, launchTimeoutMs = LAUNCH_TIMEOUT_MS, waitMs = WAIT_MS, retryAfterMs = RETRY_AFTER_FAILURE_MS, relaunchDelayMs = RELAUNCH_DELAY_MS, now = Date.now, onAutomation, terminateOnDevice,
  onNotice = () => {}, maxRestarts = MAX_RESTARTS, inUse, parkedMs, viaVpn = lanRouteViaTunnel }) {
  /** @type {'idle' | 'building' | 'launching' | 'ready' | 'failed'} */
  let phase = 'idle';
  let restarts = 0;
  /** @type {Promise<any> | undefined} */
  let starting;
  /** @type {any} */
  let failure;
  let failedAt = 0;
  /** @type {Agent | undefined} */
  let running;
  let stopped = false;
  let device = typeof deviceSpec === 'function' ? undefined : deviceSpec;
  /** @type {Forward | undefined} */
  let forwarded;
  /** @type {Forward | undefined} */
  let forwardedScreen;
  let screenPort = 0;
  // The secret the relay inside a physical iPhone's agent asks of every tunnel connection (wda-relay.m); an adopted agent keeps its own.
  let relayToken = randomBytes(32).toString('hex');
  const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANG: 'en_US.UTF-8' };

  async function tool(/** @type {string | undefined} */ given, /** @type {string} */ name) {
    if (given) return given;
    try { return await resolveBinary(name, { extraDirs: ['/usr/bin'] }); } catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: name }); }
  }

  /** `Build version 17F42` of the selected Xcode: the build is cached per Xcode, so an update rebuilds. */
  async function xcodeBuild() {
    const program = await tool(xcodebuild, 'xcodebuild');
    const run = runLogged(program, ['-version'], { env, timeoutMs: 60000, spawnImpl });
    const code = await run.done, lines = run.tail();
    const build = /Build version (\S+)/.exec(lines.join('\n'))?.[1];
    if (code !== 0 || !build) throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'xcode' });
    return { program, build };
  }

  /** Why a phone whose agent is open does not answer this Mac: a VPN that takes the local network away, or two different networks. @param {string} address */
  const unreachableReason = async address => await viaVpn(address) === true
    ? `o controle abriu no aparelho (${address}), mas a VPN deste Mac está levando esse endereço para fora da rede local. Ligue o cabo USB, ou peça a quem cuida da VPN para liberar a rede local`
    : `o controle abriu no aparelho (${address}), mas este Mac não consegue falar com ele pela rede. Confira se o Mac e o aparelho estão na mesma rede Wi-Fi, ou ligue o cabo USB`;

  /** The xctestrun of a finished build: the marker is written last, so a build cut short is never reused. */
  async function built(/** @type {string} */ derived) {
    return await access(path.join(derived, 'built')).then(() => true, () => false) ? locate(derived) : undefined;
  }

  async function ensureBuilt() {
    const { program, build } = await xcodeBuild();
    const derived = path.join(root, WDA_VERSION, device ? `build-device-${build}-${device.team}-${device.arch}-${device.hardwareUdid}-relay${RELAY_VERSION}` : `build-${build}`);
    const existing = await built(derived);
    if (existing) return { program, xctestrun: existing };
    // Two sessions on two Simulators share one build: the second waits for the first.
    if (!builds.has(derived)) {
      phase = 'building';
      builds.set(derived, (async () => {
        const { source: pinned } = await install({ root });
        // A physical iPhone's agent carries the relay of the app's route to this Mac (the iPhone's `adb reverse`); a Simulator shares the Mac's network and needs none.
        const source = device ? await relaySource(pinned) : pinned;
        await rm(derived, { recursive: true, force: true });
        await mkdir(derived, { recursive: true, mode: 0o700 });
        const common = ['-derivedDataPath', derived];
        const tail = ['GCC_TREAT_WARNINGS_AS_ERRORS=0', 'COMPILER_INDEX_STORE_ENABLE=NO'];
        const args = ['build-for-testing', '-project', path.join(source, 'WebDriverAgent.xcodeproj'), '-scheme', 'WebDriverAgentRunner',
          ...(device
            ? ['-destination', `id=${device.hardwareUdid}`, ...common, '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration', 'CODE_SIGN_STYLE=Automatic',
              `DEVELOPMENT_TEAM=${device.team}`, `PRODUCT_BUNDLE_IDENTIFIER=${device.bundleId}`, ...tail]
            : ['-destination', 'generic/platform=iOS Simulator', ...common, 'CODE_SIGNING_ALLOWED=NO', 'CODE_SIGNING_REQUIRED=NO', 'CODE_SIGN_IDENTITY=', ...tail])];
        const run = runLogged(program, args, { env, idleMs: buildIdleMs, spawnImpl, registry });
        const code = await run.done, lines = run.tail();
        const text = lines.join('\n');
        if (/license|first launch|agree/i.test(text) && code !== 0) throw new RunnerError('NATIVE_XCODE_FIRST_LAUNCH');
        const xctestrun = code === 0 ? await locate(derived) : undefined;
        if (!xctestrun) throw device ? deviceFailure(lines, 'WDA_BUILD_FAILED') : new RunnerError('WDA_BUILD_FAILED', { reason: reasonOf(lines) || `o xcodebuild terminou com código ${code}` });
        await writeFile(path.join(derived, 'built'), `${WDA_VERSION}\n`);
        return xctestrun;
      })().finally(() => builds.delete(derived)));
    }
    return { program, xctestrun: await builds.get(derived) };
  }

  async function locate(/** @type {string} */ derived) {
    const products = path.join(derived, 'Build', 'Products');
    const found = (await readdir(products).catch(() => /** @type {string[]} */ ([]))).find(name => name.endsWith('.xctestrun'));
    return found ? path.join(products, found) : undefined;
  }

  /** The agent is gone: its forwards are not reused by the next start, which opens its own. */
  function watch(/** @type {Agent} */ agent, /** @type {() => void} */ onExit = () => {}) {
    const [mine, mineScreen] = [agent.forwarded, agent.forwardedScreen];
    void agent.done.then(() => {
      onExit();
      void mine?.close().catch(() => {}); void mineScreen?.close().catch(() => {});
      if (forwarded === mine) forwarded = undefined;
      if (forwardedScreen === mineScreen) forwardedScreen = undefined;
      if (running?.child !== agent.child) return;
      running = undefined; starting = undefined; if (phase === 'ready') phase = 'idle';
      // iOS ends the test service now and then (an app install, the device locking): the agent comes back at once, not when someone next asks, a bounded number of times.
      if (stopped || restarts >= maxRestarts) return;
      restarts++;
      onNotice('warn', 'DEVICE_CONTROL_RESTART', 'O controle da tela do aparelho fechou sozinho; reabrindo agora.');
      setTimeout(() => { if (!stopped && !starting && !running) begin(); }, relaunchDelayMs).unref?.();
    });
  }

  /** The agent a previous session on this device left running, only if it is the same build and still answers ready; otherwise it is ended. */
  async function adopt(/** @type {string} */ xctestrun) {
    const id = device?.hardwareUdid ?? udid;
    await closing.get(id);
    const kept = parked.get(id);
    if (!kept) return undefined;
    parked.delete(id); clearTimeout(kept.timer);
    const status = kept.xctestrun === xctestrun ? await kept.client.status().catch(() => undefined) : undefined;
    if (status?.ready !== true) { await discard(kept); return undefined; }
    ({ forwarded, forwardedScreen, screenPort } = kept);
    if (kept.relayToken) relayToken = kept.relayToken;
    running = kept;
    watch(kept);
    await kept.client.settings(GESTURE_SETTINGS).catch(() => {});
    phase = 'ready';
    if (device) onAutomation?.(device.hardwareUdid, 'ok');
    return kept.client;
  }

  async function launch(/** @type {string} */ program, /** @type {string} */ xctestrun) {
    phase = 'launching';
    const adopted = await adopt(xctestrun);
    if (adopted) return adopted;
    // The address the agent announces is where it listens: a name lookup can hold an address it does not (IPv6, or the phone's previous one).
    let announced = /** @type {string[]} */ ([]);
    let listeningSince = 0;
    forwarded = device ? await device.forward(DEVICE_PORT, () => announced) : undefined;
    forwardedScreen = device ? await device.forward(DEVICE_MJPEG_PORT, () => announced) : undefined;
    const port = device ? DEVICE_PORT : /** @type {number} */ (await freePort());
    const mjpegPort = device ? DEVICE_MJPEG_PORT : /** @type {number} */ (await freePort());
    screenPort = forwardedScreen?.port ?? mjpegPort;
    const run = runLogged(program, ['test-without-building', '-xctestrun', xctestrun, '-destination', `id=${device?.hardwareUdid ?? udid}`],
      { env: { ...env, TEST_RUNNER_USE_PORT: String(port), TEST_RUNNER_MJPEG_SERVER_PORT: String(mjpegPort), ...(device ? { TEST_RUNNER_MR_RELAY_PORT: String(RELAY_DEVICE_PORT), TEST_RUNNER_MR_RELAY_TOKEN: relayToken } : { TEST_RUNNER_USE_IP: LOOPBACK }) }, timeoutMs: 24 * 60 * 60 * 1000, spawnImpl, registry });
    const client = clientOf({ port: forwarded?.port ?? port });
    let exited = false;
    watch({ child: run.child, done: run.done, client, xctestrun, forwarded, forwardedScreen, screenPort, relayToken }, () => { exited = true; });
    // Over Wi-Fi xcodebuild takes minutes to open the agent while it keeps reporting: only silence for `launchTimeoutMs` (or the ceiling) ends the wait.
    const ceiling = now() + LAUNCH_CEILING_MS;
    let heard = run.output(), quietSince = now();
    let missingSince = 0;
    for (;;) {
      if (stopped) { await killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); throw new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou antes do agente do iOS abrir' }); }
      if (exited && device && /UI Automation/i.test(run.tail().join('\n'))) onAutomation?.(device.hardwareUdid, 'missing');
      if (exited && iosServiceInterrupted(run.tail().join('\n'))) throw new RunnerError('WDA_SERVICE_INTERRUPTED', { reason: reasonOf(run.tail()) });
      if (exited) throw device ? deviceFailure(run.tail(), 'WDA_UNAVAILABLE') : deviceAvailability({ message: run.tail().join('\n') }) ?? new RunnerError('WDA_UNAVAILABLE', { reason: reasonOf(run.tail()) || 'o agente do iOS fechou ao abrir' });
      const status = await client.status().catch(() => undefined);
      if (status?.ready === true) break;
      const address = announcedAddress(run.tail());
      if (address && !listeningSince) { announced = [address]; listeningSince = now(); }
      // Open on the phone but not reachable from this Mac: say so in seconds, not after the ceiling.
      if (device && listeningSince && now() - listeningSince >= UNREACHABLE_MS) {
        await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
        throw new RunnerError('WDA_UNAVAILABLE', { reason: await unreachableReason(announced[0]) });
      }
      // Not found by any path: a few seconds first, the time the CoreDevice tunnel takes to come back after a network change.
      const unreachable = forwarded?.failure?.()?.message;
      missingSince = unreachable === 'DEVICE_NOT_CONNECTED' ? missingSince || now() : 0;
      if (missingSince && now() - missingSince >= MISSING_MS) {
        await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
        throw new RunnerError('IOS_DEVICE_USB_REQUIRED');
      }
      if (run.output() !== heard) { heard = run.output(); quietSince = now(); }
      if (now() - quietSince >= launchTimeoutMs || now() >= ceiling) {
        await killTree(/** @type {number} */ (run.child.pid)).catch(() => {});
        const known = device ? iosDeviceFailure({ message: run.tail().join('\n') }, 'NONE') : undefined;
        if (known && known.code !== 'NONE') throw known;
        // The agent prints its address once it listens: then it did open on the device and only this Mac cannot reach it.
        const listening = Boolean(listeningSince);
        // Past the ceiling the tool was still writing: it never got ready, which is not the same as falling silent.
        const last = reasonOf(run.tail());
        throw new RunnerError('WDA_UNAVAILABLE', { reason: listening
          ? await unreachableReason(announced[0])
          : now() >= ceiling
            ? `o agente do iOS não ficou pronto em ${Math.round(LAUNCH_CEILING_MS / 60000)} min${device ? ' (pelo cabo USB ele abre bem mais rápido que pelo Wi-Fi)' : ''}${last ? `; última mensagem do Xcode: ${last}` : ''}`
            : `o agente do iOS parou de responder enquanto abria (${Math.round((now() - quietSince) / 1000)} s sem resposta)`, pending: !listening });
      }
      await delay(POLL_MS);
    }
    // After each gesture WDA waits for the app to go idle and settle (up to 10 s and 2 s by default): measured on a Simulator, that is 0.1 to 0.9 s on top of every tap and swipe, and the next reading looks at the screen itself.
    await client.settings(GESTURE_SETTINGS).catch(() => {});
    running = { child: run.child, done: run.done, client, xctestrun, forwarded, forwardedScreen, screenPort, relayToken };
    phase = 'ready';
    // The control agent opened on a physical iPhone without stopping at its passcode prompt: UI Automation is on there.
    if (device) onAutomation?.(device.hardwareUdid, 'ok');
    return client;
  }

  /** Asks the device to close the runner app the agent left on it. */
  async function closeApp() {
    if (deviceSpec) { if (device) await terminateOnDevice?.(`${device.bundleId}.xctrunner`); return; }
    const program = await tool(xcrun, 'xcrun').catch(() => undefined);
    if (program) await runLogged(program, ['simctl', 'terminate', udid, RUNNER_BUNDLE_ID], { env, timeoutMs: 15000, spawnImpl }).done;
  }

  function begin() {
    phase = 'building';
    const since = now();
    starting = (async () => {
      if (typeof deviceSpec === 'function' && !device) device = await deviceSpec();
      const { program, xctestrun } = await ensureBuilt();
      // The test service of the system dies now and then and is back a moment later: one new try, in the same phases, before failing.
      return await launch(program, /** @type {string} */ (xctestrun)).catch(async error => {
        if (error?.code !== 'WDA_SERVICE_INTERRUPTED' || stopped) throw error;
        await delay(relaunchDelayMs);
        if (stopped) throw error;
        return launch(program, /** @type {string} */ (xctestrun));
      });
    })().then(client => {
      onNotice('info', 'DEVICE_CONTROL_READY', `Tela e toques do aparelho prontos em ${Math.max(1, Math.round((now() - since) / 1000))} s.`);
      return client;
    }, error => {
      phase = 'failed'; failure = error; failedAt = now(); starting = undefined;
      void forwarded?.close().catch(() => {}); forwarded = undefined; void forwardedScreen?.close().catch(() => {}); forwardedScreen = undefined;
      if (!stopped) onNotice('warn', 'DEVICE_CONTROL_FAILED', `A tela do aparelho não abriu${error?.details?.reason ? `: ${error.details.reason}` : ''}. O Runner tenta de novo quando a tela for aberta.`);
      throw error;
    });
    void starting.catch(() => {});
    return starting;
  }

  return {
    /** Whether it was stopped: it never starts again. */
    ended: () => stopped,
    /** idle, building, launching, ready or failed. */
    state: () => phase,
    /** The error that made it fail, while it is failed. */
    failure: () => phase === 'failed' ? failure : undefined,
    /** Why it is not ready, in words for the person. */
    reason: () => failure?.details?.reason ?? REASONS[/** @type {keyof typeof REASONS} */ (phase)] ?? '',
    /** Starts preparing without waiting. */
    warm() { if (!stopped && !starting && !(phase === 'failed' && now() - failedAt < retryAfterMs)) begin(); },
    /** The client of a running WDA; starts one if needed and waits up to `waitMs`. */
    async ready() {
      if (stopped) throw new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou' });
      if (running) return running.client;
      if (phase === 'failed' && now() - failedAt < retryAfterMs) throw failure;
      const pending = starting ?? begin();
      const outcome = await Promise.race([pending, delay(waitMs, 'late')]);
      // `pending`: still building or opening, not failed; whoever waits may simply ask again.
      if (outcome === 'late') throw new RunnerError('WDA_UNAVAILABLE', { reason: REASONS[/** @type {keyof typeof REASONS} */ (phase === 'building' ? 'building' : 'launching')], pending: true });
      return outcome;
    },
    /**
     * The relay inside a physical iPhone's agent, once the agent runs (it starts it and waits as long as the start takes, which has its own limits):
     * `open()` is a fresh stream to it (cable, CoreDevice tunnel or Wi-Fi, like the agent's own) and `token()` its secret. Fails with why the agent could not run.
     * It outlives `stop()` with `keep` (the agent stays parked on the phone): the app's route does not depend on the screen being open.
     */
    /** The relay's secret of the agent this manager runs or adopted. */
    relayToken: () => relayToken,
    async relay() {
      if (!deviceSpec) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'só o iPhone físico usa o túnel do agente' });
      if (stopped) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'a sessão terminou' });
      if (!running) await (starting ?? begin());
      const target = /** @type {DeviceTarget} */ (device);
      if (!target.stream) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'este aparelho não tem caminho até o agente' });
      return { token: () => relayToken, open: () => /** @type {NonNullable<DeviceTarget['stream']>} */ (target.stream)(RELAY_DEVICE_PORT) };
    },
    /**
     * Where the live screen streams and its size in pixels (what taps are measured in); starts WDA if needed.
     * The stream settings are best effort: an older WDA keeps its defaults and still streams.
     */
    async screen() {
      const client = await this.ready();
      await client.settings(SCREEN_SETTINGS).catch(() => {});
      const { scale, w, h } = await client.screen();
      return { url: `http://${LOOPBACK}:${screenPort}`, size: { width: Math.round(w * scale), height: Math.round(h * scale) } };
    },
    /** Ends this session's WDA session and leaves the agent for the next session on the device for a short while (`keep: false` ends it now); the build stays cached. */
    async stop({ keep = true } = {}) {
      stopped = true;
      const current = running;
      running = undefined; starting = undefined; phase = 'idle';
      const goodbye = Promise.race([current?.client.close?.().catch(() => {}), delay(SESSION_CLOSE_MS)]);
      const key = device?.hardwareUdid ?? udid;
      // Whoever opens an agent on this device now waits for this one to be left there and takes it over, instead of opening a second.
      if (current && keep && !closing.has(key)) {
        const parking = goodbye.then(() => {}).finally(() => { if (closing.get(key) === parking) closing.delete(key); });
        closing.set(key, parking);
      }
      await goodbye;
      if (current && keep) {
        // Only the WDA session ends: the runner app and its xcodebuild stay up for the next session, so nothing here can take SpringBoard down.
        const id = key, old = parked.get(id);
        forwarded = undefined; forwardedScreen = undefined;
        if (old) { parked.delete(id); clearTimeout(old.timer); }
        park(id, Object.assign(current, { closeApp, inUse, parkedMs }));
        void current.done.then(() => { if (parked.get(id) === current) { parked.delete(id); clearTimeout(current.timer); } });
        // Both share the runner app: only the old one's process goes.
        if (old && old !== current) await discard({ ...old, closeApp: undefined });
        return;
      }
      await discard({ child: current?.child, forwarded, forwardedScreen, closeApp });
      forwarded = undefined; forwardedScreen = undefined;
    },
  };
}
