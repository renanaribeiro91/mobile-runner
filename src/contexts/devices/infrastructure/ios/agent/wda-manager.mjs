// @ts-check
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { freePort } from '../../../../../shared/network/free-port.mjs';
import { devicePaths } from '../../../../../shared/domain/devices/device-paths.mjs';
import { childRegistry } from '../../../../../shared/process/execution/child-registry.mjs';
import { spawn } from '../../../../../shared/process/execution/child.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { lanRouteViaTunnel } from '../../../../device-route/infrastructure/lan/lan-route.mjs';
import { RELAY_DEVICE_PORT } from '../../../../device-route/infrastructure/ios/wda-relay.mjs';
import { installWebDriverAgent } from '../../../../toolchain/infrastructure/install/apple/install-webdriveragent.mjs';
import { managedWdaDir } from '../../../../toolchain/infrastructure/environment/toolchains.mjs';
import { agentEnv, createWdaBuild, tool } from './wda-build.mjs';
import { createWdaClient } from './wda-client.mjs';
import { DIRECT_ENV_PREFIX, anotherWay, createDirectLaunch } from './wda-direct.mjs';
import { waitAgentReady } from './wda-launch.mjs';
import { runLogged } from './wda-output.mjs';
import { SESSION_CLOSE_MS, closing, discard, park, parked } from './wda-parking.mjs';

/** @typedef {import('./wda-agent.d.mts').DeviceTarget} DeviceTarget */
/** @typedef {import('./wda-agent.d.mts').Forward} Forward */
/** @typedef {import('./wda-agent.d.mts').Agent} Agent */

/** The build waits while xcodebuild keeps writing; this much silence (never less than the old 20-minute total) means it is stuck, and 60 minutes in all is the ceiling. */
export const BUILD_IDLE_MS = 20 * 60 * 1000;

export const LAUNCH_TIMEOUT_MS = 120 * 1000;

const WAIT_MS = 60 * 1000;

const RETRY_AFTER_FAILURE_MS = 30 * 1000;

const RELAUNCH_DELAY_MS = 2000;

/** How many times an agent that closed by itself is reopened at once in one session; past that it waits to be asked, so a broken device never loops. */
const MAX_RESTARTS = 3;

/** Opening the installed agent: tried twice as it is, then installed again (at once when the first opening stayed silent); after that, Xcode opens it. */
const DIRECT_TRIES = 3;

/** An installed agent speaks within 3 s of opening; now and then the first opening after a while stays silent, and opening it again as it is may stay silent too (55 s measured). Installing it again took 3.5 s and it answered at once. */
const SILENT_OPEN_MS = 7 * 1000;

/** An installed agent answers in about 3 s: past this, the phone is most likely asking for its passcode. */
const SCREEN_WAIT_MS = 12 * 1000;

/** iOS took the agent's permission away: it still answers that it is ready and never gives a picture again. */
const PERMISSION_LOST = /Not authorized for performing UI testing actions/;

const PASSCODE = `se o iPhone pedir o código, digite nele. Para ele não pedir mais, ligue ${devicePaths.iphoneUiAutomation}`;

const RUNNER_BUNDLE_ID = 'com.facebook.WebDriverAgentRunner.xctrunner';

const runnerApp = (/** @type {DeviceTarget} */ device) => `${device.bundleId}.xctrunner`;

const DEVICE_PORT = 8100;

// WDA's live screen (multipart JPEG); default 25% quality at 10 fps is too blurry and choppy for the session panel.
const DEVICE_MJPEG_PORT = 9100;

const GESTURE_SETTINGS = { animationCoolOffTimeout: 0.1, waitForIdleTimeout: 0 };

// Half size and quality 50: the panel shows the screen at a fraction of its pixels, and taps stay measured on the full size `screen()` reports.
export const SCREEN_SETTINGS = { mjpegServerScreenshotQuality: 50, mjpegServerFramerate: 30, mjpegScalingFactor: 50 };

const REASONS = { building: 'o agente do iOS está sendo compilado pela primeira vez (leva alguns minutos); tente de novo logo', launching: 'o agente do iOS está abrindo no aparelho' };

/** A Simulator's WDA is bound to loopback: left alone it listens on every interface and takes commands from anyone. */
const LOOPBACK = '127.0.0.1';

/**
 * Builds, starts and stops the WebDriverAgent that drives one iOS Simulator, or with `device` one physical iPhone (built signed with the person's team and
 * reached through `device.forward(port)`). The build is cached per Xcode (and team, architecture and phone). A ready agent outlives its session for `parkedMs`, for the next one on the same device and build to take over, and longer only while `inUse()` says another session needs it.
 * `ready()` answers with the client when WDA is up, waits up to a minute, and otherwise says in which step it is; after `stop()` it never starts again.
 * `device` may be a function that finds its facts when the agent is first needed (a missing team then fails the agent, not the session).
 * `aside` sends the agent's app to the background once it opens, for whoever only wants to see the phone; `appInFront` is the app already open that comes back to the front instead.
 * @param {{ udid: string, aside?: boolean, appInFront?: () => string | undefined, device?: DeviceTarget | (() => Promise<DeviceTarget>), root?: string, install?: typeof installWebDriverAgent, xcodebuild?: string, xcrun?: string, spawnImpl?: typeof spawn,
 *   clientOf?: typeof createWdaClient, registry?: { remember: (pid: number | undefined) => Promise<void>, forget: (pid: number | undefined) => Promise<void> }, buildIdleMs?: number, launchTimeoutMs?: number, waitMs?: number, retryAfterMs?: number, relaunchDelayMs?: number, silentOpenMs?: number, now?: () => number, onAutomation?: (udid: string, outcome: 'ok' | 'missing') => void, terminateOnDevice?: (bundleId: string) => Promise<void>,
 *   onNotice?: (severity: 'info' | 'warn', code: string, message: string) => void, maxRestarts?: number, inUse?: () => boolean, parkedMs?: number, viaVpn?: (address: string) => Promise<boolean | null> }} deps
 */
export function createWdaManager({ udid, aside = false, appInFront = () => undefined, device: deviceSpec, root = managedWdaDir, install = installWebDriverAgent, xcodebuild, xcrun, spawnImpl = spawn, clientOf = createWdaClient, registry = childRegistry,
  buildIdleMs = BUILD_IDLE_MS, launchTimeoutMs = LAUNCH_TIMEOUT_MS, waitMs = WAIT_MS, retryAfterMs = RETRY_AFTER_FAILURE_MS, relaunchDelayMs = RELAUNCH_DELAY_MS, silentOpenMs = SILENT_OPEN_MS, now = Date.now, onAutomation, terminateOnDevice,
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
  let directMisses = 0;
  /** Opening the installed agent, which has not said it is up yet. */
  let unheard = false;
  /** The opening was ended for staying silent. */
  let silenced = false;
  // The secret the relay inside a physical iPhone's agent asks of every tunnel connection (wda-relay.m); an adopted agent keeps its own.
  let relayToken = randomBytes(32).toString('hex');
  const env = agentEnv();
  const { ensureBuilt } = createWdaBuild({ root, install, xcodebuild, buildIdleMs, spawnImpl, registry, onBuilding: () => { phase = 'building'; } });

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

  /** Opens the agent the fastest way that works on this device: the one a session left, the one installed on the phone, or through Xcode. */
  async function open(/** @type {string} */ program, /** @type {string} */ xctestrun) {
    phase = 'launching';
    const adopted = await adopt(xctestrun);
    if (adopted) return adopted;
    const viaXcode = { program, xctestrun, prefix: 'TEST_RUNNER_', args: ['test-without-building', '-xctestrun', xctestrun, '-destination', `id=${device?.hardwareUdid ?? udid}`] };
    const { coreDevice } = device ?? {};
    if (!device || !coreDevice) return launch(viaXcode);
    const tools = await tool(xcrun, 'xcrun');
    const direct = createDirectLaunch({ xcrun: tools, env, spawnImpl, registry });
    while (directMisses < DIRECT_TRIES) {
      try {
        const args = await direct.command({ xctestrun, coreDevice, bundleId: runnerApp(device), again: directMisses > 1 });
        unheard = true; silenced = false;
        const client = await launch({ program: tools, xctestrun, prefix: DIRECT_ENV_PREFIX, args, silentMs: directMisses ? undefined : silentOpenMs });
        directMisses = 0;
        return client;
      } catch (error) {
        if (stopped || !anotherWay(error)) throw error;
        directMisses = silenced ? DIRECT_TRIES - 1 : directMisses + 1;
        if (/** @type {any} */ (error)?.details?.pending) throw error;
      } finally { unheard = false; }
    }
    await direct.replaced(xctestrun);
    return launch(viaXcode);
  }

  async function launch(/** @type {{ program: string, args: string[], prefix: string, xctestrun: string, silentMs?: number }} */ { program, args, prefix, xctestrun, silentMs }) {
    // The address the agent announces is where it listens: a name lookup can hold an address it does not (IPv6, or the phone's previous one).
    let announced = /** @type {string[]} */ ([]);
    forwarded = device ? await device.forward(DEVICE_PORT, () => announced) : undefined;
    forwardedScreen = device ? await device.forward(DEVICE_MJPEG_PORT, () => announced) : undefined;
    const port = device ? DEVICE_PORT : /** @type {number} */ (await freePort());
    const mjpegPort = device ? DEVICE_MJPEG_PORT : /** @type {number} */ (await freePort());
    screenPort = forwardedScreen?.port ?? mjpegPort;
    const told = { USE_PORT: String(port), MJPEG_SERVER_PORT: String(mjpegPort), ...(device ? { MR_RELAY_PORT: String(RELAY_DEVICE_PORT), MR_RELAY_TOKEN: relayToken } : { USE_IP: LOOPBACK }) };
    let up = false, exited = false;
    const run = runLogged(program, args, { env: { ...env, ...Object.fromEntries(Object.entries(told).map(([name, value]) => [prefix + name, value])) }, timeoutMs: 24 * 60 * 60 * 1000, spawnImpl, registry,
      // Ended here, it is opened again by `watch`.
      onLine: line => { if (!up || !PERMISSION_LOST.test(line)) return; up = false; void killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); } });
    if (silentMs) setTimeout(() => { if (announced.length || up || exited) return; silenced = true; void killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); }, silentMs).unref();
    const client = clientOf({ port: forwarded?.port ?? port });
    watch({ child: run.child, done: run.done, client, xctestrun, forwarded, forwardedScreen, screenPort, relayToken }, () => { exited = true; });
    await waitAgentReady({ run, client, device, launchTimeoutMs, now, stopped: () => stopped, exited: () => exited, failure: () => forwarded?.failure?.(), viaVpn, onAddress: address => { announced = [address]; unheard = false; },
      onUiAutomationOff: () => { if (device) onAutomation?.(device.hardwareUdid, 'missing'); } });
    // After each gesture WDA waits for the app to go idle and settle (up to 10 s and 2 s by default): measured on a Simulator, that is 0.1 to 0.9 s on top of every tap and swipe, and the next reading looks at the screen itself.
    await client.settings(GESTURE_SETTINGS).catch(() => {});
    // Only the agent's own app leaves the front, and the session's app comes back to it: an app the person opened meanwhile stays.
    const app = appInFront();
    if ((app || aside) && await client.appOnTop().catch(() => '') === (device ? runnerApp(device) : RUNNER_BUNDLE_ID)) await (app ? client.activate(app) : client.pressButton('home')).catch(() => {});
    running = { child: run.child, done: run.done, client, xctestrun, forwarded, forwardedScreen, screenPort, relayToken };
    phase = 'ready'; up = true;
    // The control agent opened on a physical iPhone without stopping at its passcode prompt: UI Automation is on there.
    if (device) onAutomation?.(device.hardwareUdid, 'ok');
    return client;
  }

  /** Asks the device to close the runner app the agent left on it. */
  async function closeApp() {
    if (deviceSpec) { if (device) await terminateOnDevice?.(runnerApp(device)); return; }
    const program = await tool(xcrun, 'xcrun').catch(() => undefined);
    if (program) await runLogged(program, ['simctl', 'terminate', udid, RUNNER_BUNDLE_ID], { env, timeoutMs: 15000, spawnImpl }).done;
  }

  /** A failure is repeated for a while instead of building and opening again, except one that asking again may solve (`pending`): the phone may be back already. */
  const holdsFailure = () => phase === 'failed' && !failure?.details?.pending && now() - failedAt < retryAfterMs;

  function begin() {
    phase = 'building';
    const since = now();
    starting = (async () => {
      if (typeof deviceSpec === 'function' && !device) device = await deviceSpec();
      const { program, xctestrun } = await ensureBuilt(device);
      // The test service of the system dies now and then and is back a moment later: one new try, in the same phases, before failing.
      return await open(program, /** @type {string} */ (xctestrun)).catch(async error => {
        if (error?.code !== 'WDA_SERVICE_INTERRUPTED' || stopped) throw error;
        await delay(relaunchDelayMs);
        if (stopped) throw error;
        return open(program, /** @type {string} */ (xctestrun));
      });
    })().then(client => {
      failure = undefined;
      onNotice('info', 'DEVICE_CONTROL_READY', `Tela e toques do aparelho prontos em ${Math.max(1, Math.round((now() - since) / 1000))} s.`);
      return client;
    }, cause => {
      // A locked phone is not a failure: whoever shows the screen asks again, and it opens once the person unlocks it.
      const error = cause?.code === 'IOS_DEVICE_LOCKED' ? new RunnerError(cause.code, { reason: 'o iPhone está bloqueado; desbloqueie a tela e o Runner continua sozinho', pending: true, otherWay: true }) : cause;
      const repeated = failure?.code === error?.code && failure?.details?.reason === error?.details?.reason;
      phase = 'failed'; failure = error; failedAt = now(); starting = undefined;
      void forwarded?.close().catch(() => {}); forwarded = undefined; void forwardedScreen?.close().catch(() => {}); forwardedScreen = undefined;
      if (!stopped && !repeated) onNotice('warn', 'DEVICE_CONTROL_FAILED', `A tela do aparelho não abriu${error?.details?.reason ? `: ${error.details.reason}` : ''}.${error?.details?.pending ? '' : ' O Runner tenta de novo sozinho.'}`);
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
    warm() { if (!stopped && !starting && !holdsFailure()) begin(); },
    /** The client of a running WDA; starts one if needed and waits up to `waitMs`. */
    async ready({ within = waitMs } = {}) {
      if (stopped) throw new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou' });
      if (running) return running.client;
      if (holdsFailure()) throw failure;
      const pending = starting ?? begin();
      const outcome = await Promise.race([pending, delay(Math.min(within, waitMs), 'late', { ref: false })]);
      // `pending`: still building or opening, not failed; whoever waits may simply ask again.
      if (outcome === 'late') throw new RunnerError('WDA_UNAVAILABLE', { reason: unheard ? PASSCODE : REASONS[/** @type {keyof typeof REASONS} */ (phase === 'building' ? 'building' : 'launching')], pending: true, ...(unheard ? { otherWay: true } : phase === 'building' ? {} : { quiet: true }) });
      return outcome;
    },
    /** The relay's secret of the agent this manager runs or adopted. */
    relayToken: () => relayToken,
    /**
     * The relay inside a physical iPhone's agent, once the agent runs (it starts it and waits as long as the start takes, which has its own limits):
     * `open()` is a fresh stream to it (cable, CoreDevice tunnel or Wi-Fi, like the agent's own) and `token()` its secret. Fails with why the agent could not run.
     * It outlives `stop()` with `keep` (the agent stays parked on the phone): the app's route does not depend on the screen being open.
     */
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
      const client = await this.ready({ within: SCREEN_WAIT_MS });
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
