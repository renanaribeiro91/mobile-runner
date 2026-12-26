// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { tool } from '../build/wda-build.mjs';
import { runnerApp } from '../launch/wda-open.mjs';
import { runLogged } from '../build/wda-output.mjs';
import { announceLeaving, discard, leaveParked } from './wda-parking.mjs';
import { SESSION_CLOSE_MS } from './wda-parking.constants.mjs';
import { RUNNER_BUNDLE_ID } from './wda-manager.constants.mjs';

/** Asks the device to close the runner app the agent left on it. @param {Omit<import('../client/wda-agent.d.mts').WdaContext, 'watch'> & { deviceSpec: unknown, terminateOnDevice?: (bundleId: string) => Promise<void> }} wda */
async function closeApp({ state, deviceSpec, terminateOnDevice, udid, xcrun, env, spawnImpl }) {
  if (deviceSpec) { if (state.device) await terminateOnDevice?.(runnerApp(state.device)); return; }
  const program = await tool(xcrun, 'xcrun').catch(() => undefined);
  if (program) await runLogged(program, ['simctl', 'terminate', udid, RUNNER_BUNDLE_ID], { env, timeoutMs: 15000, spawnImpl }).done;
}

/** Ends this session's WDA session and leaves the agent for the next session on the device for a short while (`keep: false` ends it now); the build stays cached. */
export async function stopAgent(/** @type {Parameters<typeof closeApp>[0] & { inUse?: () => boolean, parkedMs?: number }} */ wda, /** @type {boolean} */ keep) {
  const { state, inUse, parkedMs } = wda;
  const close = () => closeApp(wda);
  state.stopped = true;
  const current = state.running;
  state.running = undefined; state.starting = undefined; state.phase = 'idle';
  const goodbye = Promise.race([current?.client.close?.().catch(() => {}), delay(SESSION_CLOSE_MS)]);
  const key = state.device?.hardwareUdid ?? wda.udid;
  if (current && keep) announceLeaving(key, goodbye);
  await goodbye;
  if (current && keep) {
    // Only the WDA session ends: the runner app and its xcodebuild stay up for the next session, so nothing here can take SpringBoard down.
    state.forwarded = undefined; state.forwardedScreen = undefined;
    await leaveParked(key, Object.assign(current, { closeApp: close, inUse, parkedMs }));
    return;
  }
  await discard({ child: current?.child, forwarded: state.forwarded, forwardedScreen: state.forwardedScreen, closeApp: close });
  state.forwarded = undefined; state.forwardedScreen = undefined;
}
