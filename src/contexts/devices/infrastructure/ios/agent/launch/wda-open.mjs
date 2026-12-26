// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { freePort } from '../../../../../../shared/network/free-port.mjs';
import { killTree } from '../../../../../../shared/process/termination/kill-tree.mjs';
import { RELAY_DEVICE_PORT } from '../../../../../device-route/infrastructure/ios/wda-relay.constants.mjs';
import { tool } from '../build/wda-build.mjs';
import { anotherWay, createDirectLaunch } from './wda-direct.mjs';
import { DIRECT_ENV_PREFIX } from './wda-direct.constants.mjs';
import { waitAgentReady } from './wda-launch.mjs';
import { runLogged } from '../build/wda-output.mjs';
import { park, takeParked } from '../lifecycle/wda-parking.mjs';
import { DIRECT_TRIES, PERMISSION_LOST, RUNNER_BUNDLE_ID, DEVICE_PORT, DEVICE_MJPEG_PORT, GESTURE_SETTINGS, LOOPBACK } from '../lifecycle/wda-manager.constants.mjs';

/** @typedef {import('../client/wda-agent.d.mts').DeviceTarget} DeviceTarget */
/** @typedef {import('../client/wda-agent.d.mts').WdaContext} WdaContext */

export const runnerApp = (/** @type {DeviceTarget} */ device) => `${device.bundleId}.xctrunner`;

const ended = () => new RunnerError('WDA_UNAVAILABLE', { reason: 'a sessão terminou antes do agente do iOS abrir' });

/** Takes over the agent a session left on this device, when it serves this build. */
async function adopt(/** @type {WdaContext} */ wda, /** @type {string} */ xctestrun) {
  const { state } = wda;
  const id = state.device?.hardwareUdid ?? wda.udid;
  const kept = await takeParked(id, xctestrun);
  // Stopped meanwhile: `stop` did not see it, so it goes back to wait for the next session.
  if (state.stopped) { if (kept) park(id, kept); throw ended(); }
  if (!kept) return undefined;
  ({ forwarded: state.forwarded, forwardedScreen: state.forwardedScreen, screenPort: state.screenPort } = kept);
  if (kept.relayToken) state.relayToken = kept.relayToken;
  state.running = kept;
  wda.watch(kept);
  await kept.client.settings(GESTURE_SETTINGS).catch(() => {});
  state.phase = 'ready';
  if (state.device) wda.onAutomation?.(state.device.hardwareUdid, 'ok');
  return kept.client;
}

/** Opens the agent the fastest way that works on this device: the one a session left, the one installed on the phone, or through Xcode. */
export async function openAgent(/** @type {WdaContext} */ wda, /** @type {string} */ program, /** @type {string} */ xctestrun) {
  const { state } = wda;
  state.phase = 'launching';
  const adopted = await adopt(wda, xctestrun);
  if (adopted) return adopted;
  const viaXcode = { program, xctestrun, prefix: 'TEST_RUNNER_', args: ['test-without-building', '-xctestrun', xctestrun, '-destination', `id=${state.device?.hardwareUdid ?? wda.udid}`] };
  const { coreDevice } = state.device ?? {};
  if (!state.device || !coreDevice) return launch(wda, viaXcode);
  const tools = await tool(wda.xcrun, 'xcrun');
  const direct = createDirectLaunch({ xcrun: tools, env: wda.env, spawnImpl: wda.spawnImpl, registry: wda.registry });
  while (state.directMisses < DIRECT_TRIES) {
    try {
      const args = await direct.command({ xctestrun, coreDevice, bundleId: runnerApp(state.device), again: state.directMisses > 1 });
      state.unheard = true; state.silenced = false;
      const client = await launch(wda, { program: tools, xctestrun, prefix: DIRECT_ENV_PREFIX, args, silentMs: state.directMisses ? undefined : wda.silentOpenMs });
      state.directMisses = 0;
      return client;
    } catch (error) {
      if (state.stopped || !anotherWay(error)) throw error;
      state.directMisses = state.silenced ? DIRECT_TRIES - 1 : state.directMisses + 1;
      if (/** @type {any} */ (error)?.details?.pending) throw error;
    } finally { state.unheard = false; }
  }
  await direct.replaced(xctestrun);
  return launch(wda, viaXcode);
}

/** The ports the agent listens on and the local ones that reach them, with what it is told about them. */
async function openPorts(/** @type {WdaContext} */ wda, /** @type {() => string[]} */ announced) {
  const { state } = wda, device = state.device;
  state.forwarded = device ? await device.forward(DEVICE_PORT, announced) : undefined;
  state.forwardedScreen = device ? await device.forward(DEVICE_MJPEG_PORT, announced) : undefined;
  const port = device ? DEVICE_PORT : /** @type {number} */ (await freePort());
  const mjpegPort = device ? DEVICE_MJPEG_PORT : /** @type {number} */ (await freePort());
  state.screenPort = state.forwardedScreen?.port ?? mjpegPort;
  const told = { USE_PORT: String(port), MJPEG_SERVER_PORT: String(mjpegPort), ...(device ? { MR_RELAY_PORT: String(RELAY_DEVICE_PORT), MR_RELAY_TOKEN: state.relayToken } : { USE_IP: LOOPBACK }) };
  return { port: state.forwarded?.port ?? port, told };
}

/** Only the agent's own app leaves the front, and the session's app comes back to it: an app the person opened meanwhile stays. */
async function leaveFront(/** @type {WdaContext} */ wda, /** @type {any} */ client) {
  const app = wda.appInFront(), device = wda.state.device;
  if ((app || wda.aside) && await client.appOnTop().catch(() => '') === (device ? runnerApp(device) : RUNNER_BUNDLE_ID)) await (app ? client.activate(app) : client.pressButton('home')).catch(() => {});
}

async function launch(/** @type {WdaContext} */ wda, /** @type {{ program: string, args: string[], prefix: string, xctestrun: string, silentMs?: number }} */ { program, args, prefix, xctestrun, silentMs }) {
  const { state, env, spawnImpl, registry } = wda;
  // The address the agent announces is where it listens: a name lookup can hold an address it does not (IPv6, or the phone's previous one).
  let announced = /** @type {string[]} */ ([]);
  const { port, told } = await openPorts(wda, () => announced);
  const device = state.device;
  let up = false, exited = false;
  const run = runLogged(program, args, { env: { ...env, ...Object.fromEntries(Object.entries(told).map(([name, value]) => [prefix + name, value])) }, timeoutMs: 24 * 60 * 60 * 1000, spawnImpl, registry,
    // Ended here, it is opened again by `watch`.
    onLine: line => { if (!up || !PERMISSION_LOST.test(line)) return; up = false; void killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); } });
  if (silentMs) setTimeout(() => { if (announced.length || up || exited) return; state.silenced = true; void killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); }, silentMs).unref();
  const client = wda.clientOf({ port });
  const agent = { child: run.child, done: run.done, client, xctestrun, forwarded: state.forwarded, forwardedScreen: state.forwardedScreen, screenPort: state.screenPort, relayToken: state.relayToken };
  wda.watch(agent, () => { exited = true; });
  await waitAgentReady({ run, client, device, launchTimeoutMs: wda.launchTimeoutMs, now: wda.now, stopped: () => state.stopped, exited: () => exited, failure: () => state.forwarded?.failure?.(), viaVpn: wda.viaVpn,
    onAddress: address => { announced = [address]; state.unheard = false; }, onUiAutomationOff: () => { if (device) wda.onAutomation?.(device.hardwareUdid, 'missing'); } });
  // After each gesture WDA waits for the app to go idle and settle (up to 10 s and 2 s by default): measured on a Simulator, that is 0.1 to 0.9 s on top of every tap and swipe, and the next reading looks at the screen itself.
  await client.settings(GESTURE_SETTINGS).catch(() => {});
  await leaveFront(wda, client);
  // Stopped during these last requests: `stop` did not have this agent yet, so it ends here.
  if (state.stopped) { await killTree(/** @type {number} */ (run.child.pid)).catch(() => {}); throw ended(); }
  state.running = { ...agent, forwarded: state.forwarded, forwardedScreen: state.forwardedScreen, screenPort: state.screenPort, relayToken: state.relayToken };
  state.phase = 'ready'; up = true;
  // The control agent opened on a physical iPhone without stopping at its passcode prompt: UI Automation is on there.
  if (device) wda.onAutomation?.(device.hardwareUdid, 'ok');
  return client;
}
