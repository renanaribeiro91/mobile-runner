// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { openAgent } from '../launch/wda-open.mjs';

/** @typedef {import('../client/wda-agent.d.mts').Agent} Agent */
/** @typedef {import('../client/wda-agent.d.mts').WdaContext} WdaContext */

// A locked phone is not a failure: whoever shows the screen asks again, and it opens once the person unlocks it.
const shownFailure = (/** @type {any} */ cause) => cause?.code === 'IOS_DEVICE_LOCKED' ? new RunnerError(cause.code, { reason: 'o iPhone está bloqueado; desbloqueie a tela e o Runner continua sozinho', pending: true, otherWay: true }) : cause;

/** Starting the agent, what a failed start leaves behind, and opening it again when it closes by itself. */
export function createWdaLifecycle(/** @type {Omit<WdaContext, 'watch'> & { ensureBuilt: (device: any) => Promise<any>, deviceSpec: any, relaunchDelayMs: number, maxRestarts: number, retryAfterMs: number, onNotice: (severity: 'info' | 'warn', code: string, message: string) => void }} */ options) {
  const { state, deviceSpec, ensureBuilt, relaunchDelayMs, maxRestarts, retryAfterMs, onNotice, now } = options;
  const wda = { ...options, watch };

  /** The agent is gone: its forwards are not reused by the next start, which opens its own. */
  function watch(/** @type {Agent} */ agent, /** @type {() => void} */ onExit = () => {}) {
    const [mine, mineScreen] = [agent.forwarded, agent.forwardedScreen];
    void agent.done.then(() => {
      onExit();
      void mine?.close().catch(() => {}); void mineScreen?.close().catch(() => {});
      if (state.forwarded === mine) state.forwarded = undefined;
      if (state.forwardedScreen === mineScreen) state.forwardedScreen = undefined;
      if (state.running?.child !== agent.child) return;
      state.running = undefined; state.starting = undefined; if (state.phase === 'ready') state.phase = 'idle';
      // iOS ends the test service now and then (an app install, the device locking): the agent comes back at once, not when someone next asks, a bounded number of times.
      if (state.stopped || state.restarts >= maxRestarts) return;
      state.restarts++;
      onNotice('warn', 'DEVICE_CONTROL_RESTART', 'O controle da tela do aparelho fechou sozinho; reabrindo agora.');
      setTimeout(() => { if (!state.stopped && !state.starting && !state.running) begin(); }, relaunchDelayMs).unref?.();
    });
  }

  /** The test service of the system dies now and then and is back a moment later: one new try, in the same phases, before failing. */
  async function start() {
    if (typeof deviceSpec === 'function' && !state.device) state.device = await deviceSpec();
    const { program, xctestrun } = await ensureBuilt(state.device);
    return openAgent(wda, program, /** @type {string} */ (xctestrun)).catch(async error => {
      if (error?.code !== 'WDA_SERVICE_INTERRUPTED' || state.stopped) throw error;
      await delay(relaunchDelayMs);
      if (state.stopped) throw error;
      return openAgent(wda, program, /** @type {string} */ (xctestrun));
    });
  }

  function failed(/** @type {any} */ cause) {
    const error = shownFailure(cause);
    const repeated = state.failure?.code === error?.code && state.failure?.details?.reason === error?.details?.reason;
    state.phase = 'failed'; state.failure = error; state.failedAt = now(); state.starting = undefined;
    void state.forwarded?.close().catch(() => {}); state.forwarded = undefined; void state.forwardedScreen?.close().catch(() => {}); state.forwardedScreen = undefined;
    if (!state.stopped && !repeated) onNotice('warn', 'DEVICE_CONTROL_FAILED', `A tela do aparelho não abriu${error?.details?.reason ? `: ${error.details.reason}` : ''}.${error?.details?.pending ? '' : ' O Runner tenta de novo sozinho.'}`);
    throw error;
  }

  function begin() {
    state.phase = 'building';
    const since = now();
    const starting = start().then(client => {
      state.failure = undefined;
      onNotice('info', 'DEVICE_CONTROL_READY', `Tela e toques do aparelho prontos em ${Math.max(1, Math.round((now() - since) / 1000))} s.`);
      return client;
    }, failed);
    state.starting = starting;
    void starting.catch(() => {});
    return starting;
  }

  /** A failure is repeated for a while instead of building and opening again, except one that asking again may solve (`pending`): the phone may be back already. */
  const holdsFailure = () => state.phase === 'failed' && !state.failure?.details?.pending && now() - state.failedAt < retryAfterMs;

  return { begin, holdsFailure };
}
