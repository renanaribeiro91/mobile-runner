// @ts-check
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { childRegistry } from '../../../../../../shared/process/execution/child/child-registry.mjs';
import { spawn } from '../../../../../../shared/process/execution/child/child.mjs';
import { lanRouteViaTunnel } from '../../../../../device-route/infrastructure/lan/lan-route.mjs';
import { RELAY_DEVICE_PORT } from '../../../../../device-route/infrastructure/ios/wda-relay.constants.mjs';
import { installWebDriverAgent } from '../../../../../toolchain/infrastructure/install/apple/webdriveragent/install-webdriveragent.mjs';
import { managedWdaDir } from '../../../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { agentEnv, createWdaBuild } from '../build/wda-build.mjs';
import { createWdaClient } from '../client/wda-client.mjs';
import { createWdaLifecycle } from './wda-lifecycle.mjs';
import { stopAgent } from './wda-stop.mjs';
import { BUILD_IDLE_MS, LAUNCH_TIMEOUT_MS, WAIT_MS, RETRY_AFTER_FAILURE_MS, RELAUNCH_DELAY_MS, MAX_RESTARTS, SILENT_OPEN_MS, SCREEN_WAIT_MS, PASSCODE, SCREEN_SETTINGS, REASONS, LOOPBACK, NOT_ALLOWED } from './wda-manager.constants.mjs';

/** @typedef {import('../client/wda-agent.d.mts').DeviceTarget} DeviceTarget */
/** @typedef {import('../client/wda-agent.d.mts').AgentState} AgentState */

/** What the manager knows about its agent; the pieces that open, watch and stop it share this one object. @returns {AgentState} */
const initialState = (/** @type {DeviceTarget | undefined} */ device) => ({
  phase: 'idle', restarts: 0, starting: undefined, failure: undefined, failedAt: 0, running: undefined, stopped: false, device, forwarded: undefined, forwardedScreen: undefined, screenPort: 0, directMisses: 0,
  // `unheard`: opening the installed agent, which has not said it is up yet. `silenced`: the opening was ended for staying silent.
  unheard: false, silenced: false,
  // The secret the relay inside a physical iPhone's agent asks of every tunnel connection (wda-relay.m); an adopted agent keeps its own.
  relayToken: randomBytes(32).toString('hex'),
});

/**
 * Builds, starts and stops the WebDriverAgent that drives one iOS Simulator, or with `device` one physical iPhone (built signed with the person's team and
 * reached through `device.forward(port)`). The build is cached per Xcode (and team, architecture and phone). A ready agent outlives its session for `parkedMs`, for the next one on the same device and build to take over, and longer only while `inUse()` says another session needs it.
 * `ready()` answers with the client when WDA is up, waits up to a minute, and otherwise says in which step it is; after `stop()` it never starts again.
 * `device` may be a function that finds its facts when the agent is first needed (a missing team then fails the agent, not the session).
 * `allowed()` says whether it may be opened at all: it exists for the agent, so without the agent's permission nothing opens it, not a touch, the screen nor the app's route.
 * `appInFront` is the app already open that comes back to the front once the agent opens.
 * @param {{ udid: string, allowed?: () => boolean, appInFront?: () => string | undefined, device?: DeviceTarget | (() => Promise<DeviceTarget>), root?: string, install?: typeof installWebDriverAgent, xcodebuild?: string, xcrun?: string, spawnImpl?: typeof spawn,
 *   clientOf?: typeof createWdaClient, registry?: { remember: (pid: number | undefined) => Promise<void>, forget: (pid: number | undefined) => Promise<void> }, buildIdleMs?: number, launchTimeoutMs?: number, waitMs?: number, retryAfterMs?: number, relaunchDelayMs?: number, silentOpenMs?: number, now?: () => number, onAutomation?: (udid: string, outcome: 'ok' | 'missing') => void, terminateOnDevice?: (bundleId: string) => Promise<void>,
 *   onNotice?: (severity: 'info' | 'warn', code: string, message: string) => void, maxRestarts?: number, inUse?: () => boolean, parkedMs?: number, viaVpn?: (address: string) => Promise<boolean | null> }} deps
 */
export function createWdaManager({ udid, allowed = () => true, appInFront = () => undefined, device: deviceSpec, root = managedWdaDir, install = installWebDriverAgent, xcodebuild, xcrun, spawnImpl = spawn, clientOf = createWdaClient, registry = childRegistry,
  buildIdleMs = BUILD_IDLE_MS, launchTimeoutMs = LAUNCH_TIMEOUT_MS, waitMs = WAIT_MS, retryAfterMs = RETRY_AFTER_FAILURE_MS, relaunchDelayMs = RELAUNCH_DELAY_MS, silentOpenMs = SILENT_OPEN_MS, now = Date.now, onAutomation, terminateOnDevice,
  onNotice = () => {}, maxRestarts = MAX_RESTARTS, inUse, parkedMs, viaVpn = lanRouteViaTunnel }) {
  const state = initialState(typeof deviceSpec === 'function' ? undefined : deviceSpec);
  const env = agentEnv();
  const { ensureBuilt } = createWdaBuild({ root, install, xcodebuild, buildIdleMs, spawnImpl, registry, onBuilding: () => { state.phase = 'building'; } });
  const wda = { state, udid, appInFront, deviceSpec, ensureBuilt, env, xcrun, spawnImpl, registry, clientOf, launchTimeoutMs, silentOpenMs, relaunchDelayMs, maxRestarts, retryAfterMs, now, viaVpn, onAutomation, onNotice, terminateOnDevice, inUse, parkedMs };
  const { begin, holdsFailure } = createWdaLifecycle(wda);

  return {
    /** Whether it was stopped: it never starts again. */
    ended: () => state.stopped,
    /** idle, building, launching, ready or failed. */
    state: () => state.phase,
    /** The error that made it fail, while it is failed. */
    failure: () => state.phase === 'failed' ? state.failure : undefined,
    /** Why it is not ready, in words for the person. */
    reason: () => state.failure?.details?.reason ?? REASONS[/** @type {keyof typeof REASONS} */ (state.phase)] ?? '',
    /** Starts preparing without waiting. */
    warm() { if (allowed() && !state.stopped && !state.starting && !holdsFailure()) begin(); },
    /** The client of a running WDA; starts one if needed and waits up to `waitMs`. */
    async ready({ within = waitMs } = {}) {
      if (state.stopped) throw new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou' });
      if (!allowed()) throw new RunnerError('WDA_UNAVAILABLE', { reason: NOT_ALLOWED });
      if (state.running) return state.running.client;
      if (holdsFailure()) throw state.failure;
      const pending = state.starting ?? begin();
      const outcome = await Promise.race([pending, delay(Math.min(within, waitMs), 'late', { ref: false })]);
      // `pending`: still building or opening, not failed; whoever waits may simply ask again.
      if (outcome === 'late') throw new RunnerError('WDA_UNAVAILABLE', { reason: state.unheard ? PASSCODE : REASONS[/** @type {keyof typeof REASONS} */ (state.phase === 'building' ? 'building' : 'launching')], pending: true, ...(state.unheard || state.phase === 'building' ? {} : { quiet: true }) });
      return outcome;
    },
    /** The relay's secret of the agent this manager runs or adopted. */
    relayToken: () => state.relayToken,
    /**
     * The relay inside a physical iPhone's agent, once the agent runs (it starts it and waits as long as the start takes, which has its own limits):
     * `open()` is a fresh stream to it (cable, CoreDevice tunnel or Wi-Fi, like the agent's own) and `token()` its secret. Fails with why the agent could not run.
     * It outlives `stop()` with `keep` (the agent stays parked on the phone): the app's route does not depend on the screen being open.
     */
    async relay() {
      if (!deviceSpec) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'só o iPhone físico usa o túnel do agente' });
      if (state.stopped) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'a sessão terminou' });
      if (!state.running && !allowed()) throw new RunnerError('IOS_REVERSE_FAILED', { reason: NOT_ALLOWED });
      if (!state.running) await (state.starting ?? begin());
      const target = /** @type {DeviceTarget} */ (state.device);
      if (!target.stream) throw new RunnerError('IOS_REVERSE_FAILED', { reason: 'este aparelho não tem caminho até o agente' });
      return { token: () => state.relayToken, open: () => /** @type {NonNullable<DeviceTarget['stream']>} */ (target.stream)(RELAY_DEVICE_PORT) };
    },
    /**
     * Where the live screen streams and its size in pixels (what taps are measured in); starts WDA if needed.
     * The stream settings are best effort: an older WDA keeps its defaults and still streams.
     */
    async screen() {
      const client = await this.ready({ within: SCREEN_WAIT_MS });
      await client.settings(SCREEN_SETTINGS).catch(() => {});
      const { scale, w, h } = await client.screen();
      return { url: `http://${LOOPBACK}:${state.screenPort}`, size: { width: Math.round(w * scale), height: Math.round(h * scale) } };
    },
    /** Ends this session's WDA session and leaves the agent for the next session on the device for a short while (`keep: false` ends it now); the build stays cached. */
    stop: ({ keep = true } = {}) => stopAgent(wda, keep),
  };
}
