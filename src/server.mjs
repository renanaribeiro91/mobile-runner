import { execute } from './cli.mjs';
import { recordClaudeProfile } from './contexts/agents/infrastructure/claude-profiles.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { findRepository, listRepositories, removeRepository } from './contexts/projects/application/catalog.mjs';
import { addRepository } from './contexts/projects/application/register-project.mjs';
import { createInstaller } from './contexts/installs/application/install-app.mjs';
import { isActive as isActiveInstall } from './contexts/installs/domain/install-operation.mjs';
import { readInstallable } from './contexts/build/infrastructure/native/package-info.mjs';
import { nativeDevices } from './contexts/devices/infrastructure/devices.mjs';
import { adbRunner } from './contexts/devices/infrastructure/android/adb-devices.mjs';
import { captureRenderedScreen, captureScreen } from './contexts/devices/infrastructure/screen-capture.mjs';
import { connectedPhones, listTargets } from './contexts/devices/infrastructure/device-targets.mjs';
import { coreDeviceId, devicectl, isPhysicalIos, physicalHardware } from './contexts/devices/infrastructure/ios/devicectl.mjs';
import { stillRunning, terminateApp } from './contexts/devices/infrastructure/app-launch.mjs';
import { powerOffEmulator } from './contexts/devices/infrastructure/android/emulator.mjs';
import { sendInput } from './contexts/devices/infrastructure/android/adb-input.mjs';
import { startRecording } from './contexts/devices/infrastructure/screen-recording.mjs';
import { simctlRunner } from './contexts/devices/infrastructure/ios/simulator.mjs';
import { startScreenStream } from './contexts/devices/infrastructure/screen-stream.mjs';
import { androidTool } from './contexts/toolchain/infrastructure/android-sdk.mjs';
import { createVirtualDevice, deleteVirtualDevice, virtualDeviceChoices } from './contexts/devices/infrastructure/virtual-devices.mjs';
import { readReceipt } from './contexts/build/infrastructure/artifacts/collect.mjs';
import { ownedPath } from './shared/files/owned-paths.mjs';
import { access, appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { freeBytesOf } from './shared/files/disk-free.mjs';
import { createStrayErrorLog, onStrayError } from './shared/process/stray-errors.mjs';
import { saveRoomError } from './contexts/housekeeping/domain/save-room.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSecretBridge } from './contexts/settings/infrastructure/secret-bridge.mjs';
import { installNodeRuntime } from './contexts/toolchain/infrastructure/node-runtime.mjs';
import { installStatus } from './contexts/toolchain/infrastructure/install/install-archive.mjs';
import { installAndroidEmulator } from './contexts/toolchain/infrastructure/install/install-android-emulator.mjs';
import { installAndroidSdk, updateCommandLineTools } from './contexts/toolchain/infrastructure/install/install-android-sdk.mjs';
import { installCocoaPods } from './contexts/toolchain/infrastructure/install/install-cocoapods.mjs';
import { installGit } from './contexts/toolchain/infrastructure/install/install-git.mjs';
import { installIosSimulatorRuntime } from './contexts/toolchain/infrastructure/install/install-ios-simulator.mjs';
import { installJdk } from './contexts/toolchain/infrastructure/install/install-jdk.mjs';
import { getSettings, onSettingsChanged, setSettings } from './contexts/settings/infrastructure/settings.mjs';
import { loadConfigurationContract, loadRepositoryManifest } from './contexts/projects/infrastructure/config-contracts.mjs';
import { exportEnvText, importEnvFile, resolveConfiguration } from './contexts/projects/application/configuration.mjs';
import { listSessions, readSession, stopSession, verifySession, reconcileOrphanSessions, checkedAlsoStop, withLinkUsers } from './contexts/sessions/application/session.mjs';
import { exportBody, readRequest } from './contexts/observation/infrastructure/logs/request-store.mjs';
import { createOriginResolver } from './contexts/observation/infrastructure/capture/source-origin.mjs';
import { watchSessionLogs } from './contexts/observation/infrastructure/logs/log-watch.mjs';
import { closeLogStores, eventId, onLogAppended, sessionLogStore, setLogMaxBytes } from './contexts/observation/infrastructure/logs/log-store.mjs';
import { filterLogs, isFiltered, summarizeLogs } from './contexts/observation/application/log-query.mjs';
import { dataDir } from './shared/files/paths.mjs';
import { createSessionCoordinator } from './contexts/sessions/application/start-session.mjs';
import { STOPPED_BY_YOU } from './contexts/sessions/domain/stop-reason.constants.mjs';
import { childRegistry } from './shared/process/child-registry.mjs';
import { createBatteryNotice } from './contexts/devices/application/battery-notice.mjs';
import { androidBattery, iosBattery } from './contexts/devices/domain/battery.mjs';
import { runFlow } from './contexts/devices/application/device-flow.mjs';
import { navigatePage, readPage } from './contexts/devices/application/page-navigation.mjs';
import { currentLocation } from './contexts/devices/application/device-location.mjs';
import { createShares } from './contexts/device-route/application/share.mjs';
import { fixedPortConflict, protectedPortOwner, stopPortOwner } from './contexts/sessions/application/port-conflict.mjs';
import { portOwner } from './shared/process/port-listeners.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { acquireRunnerLock } from './shared/files/runner-lock.mjs';
import { inspectRepositoryPath } from './contexts/projects/application/inspect-projects.mjs';
import { PROJECT_CONTRACT_FILE, withProjectFields } from './contexts/projects/application/project-contract.mjs';
import { contractProblemText } from './contexts/projects/domain/contract-problems.mjs';
import { draftProjectContract } from './contexts/projects/application/draft-project-contract.mjs';
import { createProjectWatch } from './contexts/source/infrastructure/project-watch.mjs';
import { RunnerError, requireCondition } from './shared/domain/errors.mjs';
import { viewOf } from './contexts/devices/domain/device-view.mjs';
import { migrateDataDir } from './contexts/housekeeping/infrastructure/data-migrations.mjs';
import { startAgentSocket } from './contexts/agents/infrastructure/agent-socket.mjs';
import { createStepRecorder } from './contexts/observation/application/step-recorder.mjs';
import { watchAppEvents } from './contexts/devices/infrastructure/android/app-events.mjs';
import { createEvidence, evidencePayloads } from './contexts/observation/application/evidence.mjs';
import { agentValidators, controlValidators, validators } from '../electron/ipc-schemas.mjs';
import { OPS, createDeviceControl } from './contexts/devices/application/device-control.mjs';
import { planner } from './planner.mjs';
import { createApprovals } from './shared/domain/approvals.mjs';
import { CONTROL_STATES, createControlRegistry } from './contexts/devices/application/device-controls.mjs';
import { startLine } from './contexts/projects/domain/version-label.mjs';
import { createAgentControl } from './contexts/devices/application/agent-control.mjs';
import { createDeviceReconnect } from './contexts/devices/application/device-reconnect.mjs';
import { latestImageFirst, startControlScreen } from './contexts/devices/application/control-screen.mjs';
import { publicSession } from './contexts/sessions/application/public-session.mjs';
import { LIVE_STATES, isUncertain } from './shared/domain/session-states.mjs';
import { createAndroidNative } from './contexts/devices/infrastructure/android/android-native.mjs';
import { createAndroidInput } from './contexts/devices/infrastructure/android/android-input.mjs';
import { createTouchInjector } from './contexts/devices/infrastructure/android/touch-injector.mjs';
import { createCdpPage } from './contexts/devices/infrastructure/web/cdp-page.mjs';
import { createIosNative, iosKeyRefusal, withNativeGestures } from './contexts/devices/infrastructure/ios/ios-native.mjs';
import { createSimctlOps } from './contexts/devices/infrastructure/ios/ops-simctl.mjs';
import { createWdaManager } from './contexts/devices/infrastructure/ios/wda-manager.mjs';
import { releaseIdleAgents, releaseParkedAgents } from './contexts/devices/infrastructure/ios/wda-parking.mjs';
import { recordAutomation } from './contexts/devices/infrastructure/device-evidence.mjs';
import { chooseTeam, signingTeams } from './contexts/devices/infrastructure/ios/signing-team.mjs';
import { createPortForward } from './contexts/devices/infrastructure/ios/usbmux-forward.mjs';
import { createIosReverse } from './contexts/device-route/infrastructure/ios-reverse.mjs';
import { startStillScreen } from './contexts/devices/infrastructure/still-screen.mjs';
import { startMjpegStream } from './contexts/devices/infrastructure/mjpeg-stream.mjs';
import { openDeviceStream, openNetworkPort } from './contexts/devices/infrastructure/device-network.mjs';
import { withLoginEnv } from './contexts/toolchain/infrastructure/login-env.mjs';
import { openDevicePort } from './contexts/devices/infrastructure/ios/ios-device-socket.mjs';
import { createDevicectlOps } from './contexts/devices/infrastructure/ios/ops-devicectl.mjs';
import { createMirroring } from './contexts/devices/infrastructure/ios/mirroring.mjs';
import { createWindowTasks } from './contexts/agents/application/window-tasks.mjs';
import { createPhoneMirror } from './contexts/devices/application/phone-mirror.mjs';
import { mirroredPhones } from './contexts/devices/domain/mirrored-phones.mjs';
import { createIosDevice } from './contexts/devices/infrastructure/ios/ios-device.mjs';
import { createAndroidOps } from './contexts/devices/infrastructure/android/ops-android.mjs';
import { createWebOps } from './contexts/devices/infrastructure/web/ops-web.mjs';
import { createWebCommandBridge } from './contexts/devices/infrastructure/web/web-command-bridge.mjs';
import { createLanBridge } from './contexts/device-route/infrastructure/lan-bridge.mjs';
import { createInspector } from './contexts/observation/application/inspector.mjs';
import { createInspectorHub } from './contexts/observation/infrastructure/inspector/hub.mjs';
import { databasesFor } from './contexts/observation/infrastructure/inspector/databases.mjs';
import { openCopy, sweepCopies } from './contexts/observation/infrastructure/inspector/sqlite.mjs';

export const secretBridge = createSecretBridge(process.parentPort);
const webBridge = createWebCommandBridge(process.parentPort);
// Connections to devices on the local network leave from main: macOS allows Local Network to the app the person sees in Settings, not to this helper.
const lanBridge = createLanBridge(process.parentPort);
const installations = new Map();
const recordingFiles = new Map();
/** The sessions whose video the window is recording with the step by step. */
const windowSteps = new Set();
/** "projeto-branch-captura-2026-12-12_14-30-05.png": what it is, then when; a second one in the same second gets a number. */
async function newRecordingFile({ sessionId, name, extension }) {
  const now = new Date(), two = value => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
  const base = (name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '').slice(0, 100) || sessionId?.slice(0, 8) || 'espelhamento';
  for (let copy = 1; ; copy += 1) {
    const file = await ownedPath(dataDir, `recordings/${base}-${stamp}${copy > 1 ? `-${copy}` : ''}.${extension}`);
    if (await access(file).then(() => false, () => true)) return file;
  }
}
const INSTALL_WAIT_MS = 4 * 60 * 1000;
/** What an agent gets back: the end of the install, or `started` when it is still running after the wait (ask again to keep waiting). */
async function installOutcome(key, identity) {
  const { outcome } = installations.get(key);
  let timer;
  const done = await Promise.race([outcome, new Promise(resolve => { timer = setTimeout(resolve, INSTALL_WAIT_MS, { status: 'started' }); })]);
  clearTimeout(timer);
  return { ...identity, ...done };
}
const installers = {
  node: ({ version }, options) => installNodeRuntime(version, options),
  jdk: ({ version }, options) => installJdk(Number(version ?? 21), options),
  'android-cmdline-tools': (_payload, options) => updateCommandLineTools(options),
  'android-sdk': ({ acceptLicenses, apiLevel, buildTools }, options) => installAndroidSdk({ acceptLicenses, apiLevel, buildTools, ...options }),
  'android-emulator': ({ acceptLicenses, apiLevel }, options) => installAndroidEmulator({ acceptLicenses, apiLevel, ...options }),
  cocoapods: ({ version }, options) => installCocoaPods({ version, ...options }),
  'ios-simulator-runtime': (_payload, options) => installIosSimulatorRuntime(options),
  git: (_payload, options) => installGit(options),
};
// A project a session links is started like any other session, so it is listed and announces its changes.
const inspectorDir = fileURLToPath(new URL('../dist/inspector/', import.meta.url));
const confirmReplace = (request, signal) => actionApprovals.confirm({ op: 'replace_app', app: request.appId, device: request.deviceName ?? request.device, source: request.source }, { signal });
function prepareControl(sessionId, platform, device) {
  if (agentChoice.get(sessionId) === false || !(engaged.has(sessionId) || controlForAll)) return;
  engaged.add(sessionId);
  warmControl(sessionId, platform, device);
}
function warmControl(sessionId, platform, device) {
  // Asked again when the app installs: one that failed while the app built gets its new try now, not when the screen is opened.
  const held = preparedWda.get(sessionId) ?? preparedInjectors.get(sessionId);
  if (held) { void held.warm(); return; }
  if (controls.peek(sessionId)) { controls.warm(sessionId); return; }
  if (platform === 'android') { const injector = androidInjector(device); preparedInjectors.set(sessionId, injector); void injector.warm(); return; }
  if (platform !== 'ios') return;
  const wda = isPhysicalIos(device) ? physicalWda(sessionId, device) : simulatorWda(sessionId, device);
  preparedWda.set(sessionId, wda);
  wda.warm();
}
const coordinator = createSessionCoordinator({ planner, secretBridge, confirmReplace,
  prepareControl, openIosReverse,
  onDeviceBack: sessionId => reconnectDevice(sessionId), onLocation: sessionId => process.parentPort.postMessage({ event: 'session.page', payload: { sessionId } }), onStep: (id, step) => stepRecorder.note(id, step), onChange: id => { const live = coordinator.get(id); if (live?.appStatus === 'CLOSED') stepRecorder.note(id, { action: 'closed' }); if (live) emitSession(publicSession(live)); }, inspectorAgentSource: () => readFile(path.join(inspectorDir, 'agent/chobitsu.js'), 'utf8'),
  startLinked: async intent => {
    const report = await planSessionIntent(intent);
    if (report.status !== 'READY') throw Object.assign(new Error(), { code: report.items.find(item => !['ok', 'warn'].includes(item.status))?.code ?? 'PREFLIGHT_NOT_READY' });
    return launchSession(intent, report.planDigest);
  } });
const installer = createInstaller({ confirmReplace, root: dataDir, devices: nativeDevices, readPackage: readInstallable, coordinator, plan: planSessionIntent, emit: message => process.parentPort.postMessage(message) });
const shares = createShares();
const stepRecorder = createStepRecorder({ read: id => readSession(dataDir, id), logs: query => queryLogs(query), readBody: readRequest, projectName: id => projectName(id),
  watchPhone: (state, note) => state.platform === 'android' && state.device?.id && state.artifact?.appId ? watchAppEvents({ device: state.device.id, appId: state.artifact.appId, note }) : () => {} });
const windowTasks = createWindowTasks({ post: payload => process.parentPort.postMessage({ event: 'window.task', payload }) });
const evidence = createEvidence({ dataDir, windowRecord: (sessionId, action, options) => windowTasks.ask('session.record', { sessionId, action, ...options }), steps: stepRecorder, live: id => coordinator.get(id), read: id => readSession(dataDir, id), logs: query => queryLogs(query), captureScreen: captureRenderedScreen, controlScreen: (id, options) => printOf(id, options), startRecording, projectName: id => projectName(id),
  webRecord: (id, action, params) => webBridge.command(id, action === 'start' ? 'Runner.recordStart' : 'Runner.recordStop', params) });
const starts = new Map();
// One live screen per session; frames go to the window as events, never through a request/response.
const screens = new Map();
// A checkout, pull or edit of the project file reaches the open screens at once: they read the project again on this event.
const projectWatch = createProjectWatch({ notify: repositoryId => process.parentPort.postMessage({ event: 'project.changed', payload: { repositoryId } }) });
const watchProject = async repositoryId => {
  if (!repositoryId || projectWatch.has(repositoryId)) return;
  const registered = await findRepository(dataDir, repositoryId, { optional: true }).catch(() => null);
  if (registered) await projectWatch.add(registered.id, registered.checkoutPath, path.join(registered.manifest?.packageRoot ?? '.', PROJECT_CONTRACT_FILE));
};
// The device control a session starts preparing as soon as its device is known, while the app still builds: the iPhone's WebDriverAgent or the Android touch server. The controller adopts it when it opens.
const engaged = new Set();
const agentChoice = new Map();
let controlForAll = false;
void getSettings().then(value => { controlForAll = value.agentControlAll === true; }, () => {});
onSettingsChanged(value => {
  const on = value.agentControlAll === true;
  if (on === controlForAll) return;
  controlForAll = on;
  const open = coordinator.states().filter(session => session.device?.id && CONTROL_STATES.has(session.state)).map(session => session.id);
  for (const sessionId of applyToOpen(on, open)) void restartIosScreen(sessionId).catch(() => {});
});
// The switch (`engaged`) turns the device's control on or off. On the iPhone and the Simulator nothing of it runs while it is off; the Android touch server is invisible on the phone, so the person's open screen keeps it ready whatever the switch says.
const androidWantsTouch = sessionId => engaged.has(sessionId) || wantedScreens.has(sessionId);
const preparedWda = new Map();
const preparedInjectors = new Map();
const wdaOf = (sessionId, create) => { const held = preparedWda.get(sessionId); preparedWda.delete(sessionId); return held ?? create(); };
const injectorOf = (sessionId, device) => { const held = preparedInjectors.get(sessionId); preparedInjectors.delete(sessionId); return held ?? androidInjector(device); };
const androidInjector = device => createTouchInjector({ device, adb: () => androidTool('adb'), exec: adbRunner(device) });
const releasePrepared = sessionId => {
  const held = [preparedWda, preparedInjectors].map(prepared => { const one = prepared.get(sessionId); prepared.delete(sessionId); return one; }).filter(Boolean);
  return held.length ? Promise.all(held.map(one => one.stop())) : undefined;
};
// What the agent sees and does on a live session's device; one queue and one set of element refs per session.
const controls = createControlRegistry({ open: (sessionId, refs) => {
  const live = coordinator.get(sessionId);
  const adapters = live.platform === 'web' ? webAdapters(sessionId)
    : live.platform === 'android' && live.device?.id ? androidAdapters(sessionId, live.device.id, live.artifact?.appId)
    : live.platform === 'ios' && live.device?.id ? (isPhysicalIos(live.device.id) ? physicalIosAdapters(sessionId, live.device.id, live.artifact?.appId) : iosSimulatorAdapters(sessionId, live.device.id, live.artifact?.appId)) : {};
  // A destructive op the agent asks for reaches the person here; only their answer (`device.approve`) lets it run.
  const ask = request => process.parentPort.postMessage({ event: 'device.confirmation', payload: { sessionId, ...request, ...(live.device?.name ? { device: live.device.name } : {}) } });
  return { close: () => adapters.close?.(), screen: adapters.screen, warm: adapters.warm, control: createDeviceControl({ platform: live.platform, refs, log: event => activityLog(sessionId, event), ask, ...adapters }) };
} });
// The Android SDK terms are Google's: the window shows the request and only the person's yes lets an agent's install run sdkmanager --licenses.
const actionApprovals = createApprovals({ ask: request => process.parentPort.postMessage({ event: 'device.confirmation', payload: request }) });
void sweepCopies();
const inspector = createInspector({ hub: createInspectorHub({ assetsDir: path.join(inspectorDir, 'ui'), onInspectMode: (sessionId, on) => process.parentPort.postMessage({ event: 'inspector.inspectMode', payload: { sessionId, on } }) }), linkOf: inspectorLink,
  // The iPhone's WebKit Web Inspector connection (the Simulator always, the iPhone on the cable) reads what the page agent cannot: HttpOnly cookies.
  webkitOf: sessionId => coordinator.get(sessionId)?.platform === 'ios' ? coordinator.pageOf(sessionId) : undefined,
  databasesOf: async sessionId => { const live = coordinator.get(sessionId); return live ? databasesFor({ platform: live.platform, device: live.device?.id, appId: live.artifact?.appId }) : undefined; }, openCopy });
/** The page the inspector looks at: the session's own browser window, the Android WebView's DevTools socket, or the agent the Live Reload route injects (always the case on an iPhone). */
const watchedAgents = new WeakSet();
const watchedPages = new Map();
async function inspectorLink(sessionId) {
  const live = coordinator.get(sessionId);
  if (!CONTROL_STATES.has(live?.state)) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
  if (live.platform === 'web') return { via: 'web', link: { command: (method, params) => webBridge.command(sessionId, method, params, true), subscribe: handler => webBridge.subscribe(sessionId, handler) } };
  const page = live.platform === 'android' ? coordinator.pageOf(sessionId) : undefined;
  if (page) {
    if (!watchedPages.has(sessionId)) watchedPages.set(sessionId, coordinator.watchPage(sessionId, attached => process.parentPort.postMessage({ event: 'inspector.state', payload: { sessionId, state: attached ? 'ready' : 'restarting' } })));
    return { via: 'cdp', link: page };
  }
  const agent = coordinator.agentOf(sessionId);
  if (agent && !watchedAgents.has(agent)) {
    watchedAgents.add(agent);
    agent.observe(state => process.parentPort.postMessage({ event: 'inspector.state', payload: { sessionId, state: state === 'lost' ? 'restarting' : 'ready' } }));
  }
  const reason = 'Este app foi instalado sem Live Reload: o inspetor lê a página pela rota do Live Reload. Rode a sessão com Live Reload.';
  if (!agent) throw new RunnerError('INSPECTOR_UNAVAILABLE', { reason });
  const link = await agent.want(10000);
  if (!link) throw new RunnerError('INSPECTOR_FAILED', { reason: agent.listening()
    ? 'O Mac chamou o app e a página dele não respondeu em 10 s. Confira se a tela do iPhone está ligada e com o app aberto, e se o iPhone ainda alcança o Mac pela rede.'
    : 'Nenhuma página do app está ligada ao Live Reload do Mac agora. Confira se o iPhone alcança o Mac pela rede (uma VPN pode bloquear) e recarregue o app.' });
  return { via: 'agent', link };
}
function assertControllable(sessionId) {
  if (!CONTROL_STATES.has(coordinator.get(sessionId)?.state)) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
}
function actingOf(sessionId, by, start = true) {
  try { return controlOf(sessionId, by, start); }
  catch (error) {
    if (by === 'agent' && error?.code === 'AGENT_CONTROL_OFF') void agentNote(sessionId, 'Não agiu: o controle pelo agente está desligado nesta sessão', 'refused', 'warn');
    throw error;
  }
}
/** On an iPhone or Simulator the person's touch and typing go through the device automator: with the control off they are refused instead of starting it, and a key the iPhone does not have is refused as missing. */
function assertPersonMayTouch(sessionId, by, action, args = {}) {
  assertControllable(sessionId);
  const live = coordinator.get(sessionId);
  if (by !== 'person' || live?.platform !== 'ios') return;
  const refusal = action === 'press' ? iosKeyRefusal(args.key, isPhysicalIos(live.device?.id)) : null;
  if (refusal) throw refusal;
  if (!engaged.has(sessionId)) throw new RunnerError('IOS_CONTROL_OFF');
}
function controlOf(sessionId, by = 'person', start = true) {
  assertControllable(sessionId);
  if (by === 'agent' && ['android', 'ios'].includes(coordinator.get(sessionId)?.platform)) {
    if (agentChoice.get(sessionId) === false) throw new RunnerError('AGENT_CONTROL_OFF');
    if (start && engage(sessionId)) { void agentNote(sessionId, 'Ligou o controle do aparelho', 'engage'); void restartIosScreen(sessionId); }
  }
  return controls.of(sessionId);
}
const { engage, disengage, applyToOpen } = createAgentControl({ engaged, chosen: sessionId => agentChoice.get(sessionId), release: releasePrepared, idle: sessionId => controls.peek(sessionId)?.idle?.(), drop: async sessionId => { await controls.drop(sessionId, { keepRefs: true }); await releaseIdleAgents(); }, inUse: sessionId => coordinator.get(sessionId)?.platform === 'android' && wantedScreens.has(sessionId),
  warm: sessionId => { const live = coordinator.get(sessionId); if (live) warmControl(sessionId, live.platform, live.device?.id); } });
async function agentControl(sessionId) {
  assertControllable(sessionId);
  const live = coordinator.get(sessionId);
  const enabled = engaged.has(sessionId);
  const caps = enabled ? controls.of(sessionId).capabilities() : undefined;
  if (caps?.state === 'ready' && screens.get(sessionId)?.still && wantedScreens.has(sessionId)) { stopScreen(sessionId); await beginScreen(sessionId, live).catch(() => {}); }
  return { enabled, declined: agentChoice.get(sessionId) === false, general: controlForAll, state: caps?.state ?? 'idle', ...(caps?.code ? { code: caps.code } : {}), ...(caps?.reason ? { reason: caps.reason } : {}), ...(caps?.action ? { action: caps.action } : {}) };
}
/** The picture of the screen is the device control's own: asking for it is the agent's action (it turns the control on), and a session whose switch was turned off answers that the control is off. A look that must not turn anything on (`start` false) needs the control already on. */
async function printOf(sessionId, { start = true } = {}) {
  const live = coordinator.get(sessionId);
  if (!start && live?.platform === 'ios' && isPhysicalIos(live.device?.id) && !engaged.has(sessionId)) throw new RunnerError('AGENT_CONTROL_OFF');
  return actingOf(sessionId, 'agent', start).screenshot();
}
const mirrors = new Map();
const mirrorOf = sessionId => { if (!mirrors.has(sessionId)) mirrors.set(sessionId, createMirroring()); return mirrors.get(sessionId); };
/** The command line of the page the app shows: the session's browser window, or the WebView the recorder already holds; none for a native screen. */
function pageCommand(sessionId) {
  if (coordinator.get(sessionId)?.platform === 'web') return (/** @type {string} */ method, /** @type {object} */ params) => webBridge.command(sessionId, method, params, false, method === 'Page.getNavigationHistory');
  const page = coordinator.pageOf(sessionId);
  return page ? (/** @type {string} */ method, /** @type {object} */ params) => page.command(method, params) : null;
}
/** Where the app is, for the address bar, and the size a browser page is shown at (null: the window's own, or no window open). */
async function pageState(sessionId) {
  assertControllable(sessionId);
  const live = coordinator.get(sessionId);
  const [page, size] = await Promise.all([
    readPage({ run: pageCommand(sessionId), platform: live?.platform, url: coordinator.pageUrl(sessionId), serverUrl: live?.serverUrl }),
    live?.platform === 'web' ? webBridge.command(sessionId, 'Runner.pageSize', undefined, false, true).catch(() => null) : null,
  ]);
  return { ...page, size };
}
/** Back, forward, reload or a typed address. */
async function navigateSession({ sessionId, action, url }) {
  const control = controlOf(sessionId);
  return navigatePage({ run: pageCommand(sessionId), platform: coordinator.get(sessionId)?.platform, control, action, url });
}
// The page of the app's WebView is the connection the recorder already holds: the controller rides on it, never opens another.
function webAdapters(sessionId) {
  const command = (method, params) => webBridge.command(sessionId, method, params);
  return { web: createCdpPage({ command, live: true }), operations: createWebOps({ command }) };
}
function androidAdapters(sessionId, device, appId) {
  const web = createCdpPage({ command: (method, params) => {
    const page = coordinator.pageOf(sessionId);
    return page ? page.command(method, params) : Promise.reject(new RunnerError('WEBVIEW_NOT_DEBUGGABLE'));
  } });
  const adb = adbRunner(device);
  // Gestures ride on a server kept running on the device; when it cannot be had the plain `adb shell input` takes over and the session's log says why, once.
  const injector = injectorOf(sessionId, device);
  const input = createAndroidInput({ injector, sleep: delay, fallback: action => sendInput('android', device, action),
    report: reason => void noticeInSession(sessionId, 'TOUCH_INJECTOR_UNAVAILABLE', `Os toques seguem funcionando neste aparelho, só um pouco mais devagar, porque o toque rápido não ficou pronto. Motivo: ${reason}.`) });
  if (androidWantsTouch(sessionId)) void injector.warm();
  return { native: createAndroidNative({ adb, input: input.input, touch: input.touch, liveTouch: input.live, web, note: unlockNote(sessionId),
    capture: async () => (await captureRenderedScreen('android', device)).toString('base64') }), web, operations: createAndroidOps({ adb, emulator: device.startsWith('emulator-'), appId }), close: () => injector.stop(), warm: () => void injector.warm() };
}
// A Simulator is driven by WebDriverAgent (built once, started with the session) and changed with simctl; the app's WebView rides on the recorder's Web Inspector page.
function iosSimulatorAdapters(sessionId, device, appId) {
  const wda = wdaOf(sessionId, () => simulatorWda(sessionId, device));
  if (engaged.has(sessionId)) wda.warm();
  const reader = createCdpPage({ command: (method, params) => {
    const page = coordinator.pageOf(sessionId);
    return page ? page.command(method, params) : Promise.reject(new RunnerError('WEBVIEW_NOT_DEBUGGABLE'));
  } });
  const native = createIosNative({ wda, web: reader, appId, note: unlockNote(sessionId), capture: async () => (await captureRenderedScreen('ios', device)).toString('base64') });
  return { native, web: withNativeGestures(reader, native), operations: createSimctlOps({ simctl: simctlRunner(device), appId }), close: () => wda.stop(), screen: () => wda.screen(), warm: () => wda.warm() };
}
// A real iPhone is driven by WebDriverAgent signed with the team of this Mac's keychain and reached over usbmux with the cable or over Wi-Fi without it; without a way to sign it, by the iPhone Mirroring window.
const controlNotices = sessionId => (severity, code, message) => void noticeInSession(sessionId, code, message, severity);
/** The sessions whose app reaches this Mac through the agent on the iPhone. */
const tunnels = new Set();
/** Whether some session still needs the agent of this device: its control is on, its app's route goes through it, or it is opening there (or on a device not known yet) and may ask for it at once. */
const agentInUse = device => phoneMirror.has(device) || coordinator.states().some(session => session.platform === 'ios' && (session.device?.id ?? device) === device
  && (engaged.has(session.id) || tunnels.has(session.id) || session.state === 'READY' || session.state === 'STARTING'));
const simulatorWda = (sessionId, device) => createWdaManager({ udid: device, inUse: () => agentInUse(device), onNotice: controlNotices(sessionId) });
const physicalWda = (sessionId, device) => { phoneMirror.handOver(device); return remember(sessionId, device, physicalAgent(device, { onNotice: controlNotices(sessionId), peers: () => coordinator.peersOf(sessionId) })); };
/** The Runner's agent on a real iPhone: a session drives it, the mirror only looks through it. */
const physicalAgent = (device, { onNotice = () => {}, peers = () => [] } = {}) => createWdaManager({ udid: device, inUse: () => agentInUse(device), onNotice, device: async () => {
    const hardware = await physicalHardware(device);
    const team = chooseTeam(await signingTeams(), (await getSettings()).iosSigningTeam ?? undefined);
    // The CoreDevice tunnel comes first: it reaches the phone with or without a VPN and without Local Network permission; it is read again when a connection fails (a network change renews it).
    let tunnel = hardware.tunnel;
    let renewing;
    const renewTunnel = () => { renewing ??= physicalHardware(device).then(found => { tunnel = found.tunnel; }, () => {}).finally(() => { renewing = undefined; }); };
    return { hardwareUdid: hardware.udid, arch: hardware.arch, team, bundleId: `dev.mobilerunner.wda.${team.toLowerCase()}`,
      forward: (port, announced = () => []) => createPortForward({ open: () => stream(port, announced) }), stream };
    function stream(port, announced = () => []) {
      return openDeviceStream({ usb: () => openDevicePort({ udid: hardware.udid, port }),
        network: () => openNetworkPort({ hostname: hardware.hostname, port, connect: lanBridge.connect, extra: () => [...(tunnel ? [tunnel] : []), ...announced(), ...peers()] })
          .catch(error => { if (error?.message === 'DEVICE_NOT_CONNECTED') renewTunnel(); throw error; }) });
    }
  }, terminateOnDevice: bundleId => terminateApp('ios', device, bundleId), onAutomation: (hardwareUdid, outcome) => { void recordAutomation(dataDir, hardwareUdid, outcome, Date.now(), () => process.parentPort.postMessage({ event: 'device.evidence', payload: {} })).catch(() => {}); } });
// The iPhone's agent of each session, whoever created it (the control or the app's route): the route's relay lives in it.
const sessionWda = new Map();
const remember = (sessionId, device, wda) => { sessionWda.set(sessionId, { device, wda }); return wda; };
/**
 * The route of a physical iPhone's app to this Mac through the relay in the session's agent (ios-reverse.mjs). The agent starts for the route even with the
 * control switch off: touch and typing stay refused by the core (IOS_CONTROL_OFF), only the tunnel uses it. Fails with why the agent could not run.
 */
async function openIosReverse(sessionId, device, { onState = () => {} } = {}) {
  if (!sessionWda.has(sessionId)) warmControl(sessionId, 'ios', device);
  const { open } = await sessionWda.get(sessionId).wda.relay();
  tunnels.add(sessionId);
  // The control may replace the agent later (switch on, retry): the secret is always that of the session's agent now. A tunnel that falls asks for the agent
  // again (a no-op while it runs), so an agent that ended is opened anew and the tunnel comes back by itself.
  return createIosReverse({ open, token: () => sessionWda.get(sessionId)?.wda.relayToken() ?? '',
    onState: state => { if (state === 'down' && isLive(sessionId)) warmControl(sessionId, 'ios', device); onState(state); } });
}
function physicalIosAdapters(sessionId, device, appId) {
  const wda = wdaOf(sessionId, () => physicalWda(sessionId, device));
  if (engaged.has(sessionId)) wda.warm();
  const reader = createCdpPage({ command: (method, params) => {
    const page = coordinator.pageOf(sessionId);
    return page ? page.command(method, params) : Promise.reject(new RunnerError('WEBVIEW_NOT_DEBUGGABLE'));
  } });
  const native = createIosNative({ wda, web: reader, appId, physical: true, note: unlockNote(sessionId), capture: async () => (await (await wda.ready()).screenshot()) });
  const pair = createIosDevice({ wda, native, web: withNativeGestures(reader, native), mirroring: mirrorOf(sessionId), ops: OPS });
  return { ...pair, close: () => wda.stop(), screen: () => wda.screen(), warm: () => wda.warm(),
    operations: createDevicectlOps({ devicectl, deviceId: coreDeviceId(device), appId, terminate: app => terminateApp('ios', device, app), running: app => stillRunning('ios', device, app) }) };
}
// What the agent changes on a session leaves one `activity` line in its log, through the session's shared store.
const activityLog = async (sessionId, event) => {
  const { root } = await readSession(dataDir, sessionId);
  if (!isLive(sessionId)) return;
  await sessionLogStore({ sessionRoot: root, sessionId }).append(event);
  // The window outlines what the agent touched on the picture while the line is still news.
  if (event.channel === 'activity') process.parentPort.postMessage({ event: 'device.activity', payload: { sessionId, message: event.message, ...event.detail } });
};
const startNote = async (id, intent) => {
  const [project, options] = await Promise.all([projectName(intent.repositoryId), import('./contexts/sessions/application/plan-session.mjs').then(({ sessionOptions }) => sessionOptions(dataDir, { repositoryId: intent.repositoryId, sourceMode: 'local' })).catch(() => null)]);
  const variant = intent.variant ? options?.contract?.names?.variants?.[intent.variant] ?? intent.variant : undefined;
  return agentNote(id, `Iniciou ${startLine({ ref: intent.ref, project, variant, platform: coordinator.get(id)?.platform, device: coordinator.get(id)?.device?.name })}`, 'start');
};
const unlockNote = sessionId => (text, severity) => void agentNote(sessionId, text, 'unlock', severity);
const agentNote = (sessionId, message, verb, severity = 'info') => activityLog(sessionId, { channel: 'activity', severity, message, ts: new Date().toISOString(), detail: { verb, ...(severity === 'info' ? { ok: true } : {}) } }).catch(() => {});
// A fact about the session that is neither a change the agent made nor the app's own: it goes to the session log as a warning of the Runner.
const noticeInSession = (sessionId, code, message, severity = 'warn') => readSession(dataDir, sessionId)
  .then(({ root }) => isLive(sessionId) && sessionLogStore({ sessionRoot: root, sessionId }).append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() })).catch(() => {});
const AGENT_ACTIVITY = { 'session.capture': ['capture', 'Tirou um print da tela'], 'session.evidence': ['evidence', 'Montou a pasta de evidências'], 'session.stop': ['stop', 'Parou a sessão'] };
const stopScreen = sessionId => { screens.get(sessionId)?.stop(); screens.delete(sessionId); };
/** The sessions whose window asked for the screen and did not close it: they are the ones that start again by themselves when the device comes back. */
const wantedScreens = new Set();
async function beginScreen(sessionId, live) {
  wantedScreens.add(sessionId);
  const emit = latestImageFirst(frame => {
    if (frame.kind === 'end') screens.delete(sessionId);
    process.parentPort.postMessage({ event: 'device.screen', payload: { sessionId, ...frame } });
  });
  const on = engaged.has(sessionId);
  // The Android touch server is invisible on the phone, so the open screen keeps it ready whatever the switch says; on iOS the control runs only with the switch on.
  if (live.platform === 'android') { try { controls.of(sessionId); controls.warm(sessionId); } catch { /* the screen below says what is wrong */ } }
  const off = live.platform === 'ios' && isPhysicalIos(live.device.id) && !on;
  const ready = live.platform === 'ios' && on && controls.peek(sessionId)?.capabilities().state === 'ready';
  // A physical iPhone with a usable signing team is shown by its control only: the Mirroring would lock the phone, so the window waits for the control to open. Without a team the Mirroring is the way.
  const viaControl = ready || (live.platform === 'ios' && on && isPhysicalIos(live.device.id) && (await signingTeams().catch(() => [])).length > 0);
  /** @type {{ stop: () => void, wake?: () => void }} */
  let stream = { stop() {} };
  if (off) emit({ kind: 'off', text: 'Controle desligado: use o app no próprio iPhone. Ligue Controle pelo agente para ver e tocar por aqui.' });
  else if (live.platform !== 'ios') stream = await startScreenStream(live.platform, live.device.id, emit);
  else if (viaControl && !ready) { emit({ kind: 'wait', text: 'o controle do iPhone (na primeira vez neste Mac pode levar alguns minutos)' }); stream = startIosScreen(sessionId, emit); }
  else stream = viaControl ? startIosScreen(sessionId, emit) : startStillScreen({ capture: () => stillOf(sessionId, live.device.id), emit, interactive: on });
  const shown = { still: live.platform === 'ios' && !viaControl && !off, wake: () => stream.wake?.(), stop() { stream.stop(); emit.stop(); } };
  screens.set(sessionId, shown);
  if (shown.still && on) void upgradeWhenReady(sessionId, live, shown);
}
/** The switch changed on an iPhone or Simulator whose screen is open: the screen starts again the way the new state shows it. */
async function restartIosScreen(sessionId) {
  const live = coordinator.get(sessionId);
  if (live?.platform !== 'ios' || !wantedScreens.has(sessionId)) return;
  stopScreen(sessionId);
  await beginScreen(sessionId, live).catch(() => {});
}
/** The picture an iPhone shows while its control prepares is replaced by the control's own stream as soon as it is ready, with no one asking. */
async function upgradeWhenReady(sessionId, live, shown) {
  for (let waited = 0; waited < 15 * 60 * 1000 && screens.get(sessionId) === shown && wantedScreens.has(sessionId); waited += 1000) {
    const state = controls.peek(sessionId)?.capabilities().state;
    if (state === 'ready') { stopScreen(sessionId); await beginScreen(sessionId, live).catch(() => {}); return; }
    if (state && state !== 'idle' && state !== 'preparing') return;
    await delay(1000);
  }
}
/** The device answers again after being lost: its control starts from nothing (the build it needs is kept), the window's screen restarts without a click and the window is told with `device.reconnected`. */
const reconnectDevice = createDeviceReconnect({ live: sessionId => coordinator.get(sessionId), stopScreen, releasePrepared, drop: sessionId => controls.drop(sessionId, { keepRefs: true }), prepare: prepareControl,
  wantsScreen: sessionId => wantedScreens.has(sessionId), beginScreen, notify: sessionId => { if (engaged.has(sessionId)) void agentNote(sessionId, 'Reconectou ao aparelho', 'reconnect'); process.parentPort.postMessage({ event: 'device.reconnected', payload: { sessionId } }); } });
async function stillOf(sessionId, device) {
  if (!isPhysicalIos(device)) return captureScreen('ios', device, 'jpeg');
  return Buffer.from(await mirrorShot(sessionId), 'base64');
}
const mirrorShot = sessionId => mirroringShot(mirrorOf(sessionId), 'Para ver o iPhone aqui sem o controle pelo agente', 'Ou ligue "Controle pelo agente" na sessão.');
/** The picture of the iPhone Mirroring app; while the app is not ready the window waits and says what the person does. */
async function mirroringShot(app, purpose, otherWay) {
  try { return await app.screenshot(); }
  catch (error) {
    if (!String(error?.code).startsWith('MIRRORING_')) throw error;
    throw new RunnerError(error.code, { ...error.details, pending: true, reason: `${purpose}, ${error.details?.reason ?? 'abra o app iPhone Mirroring'}. ${otherWay}` });
  }
}
let mirroringApp;
const phoneMirror = createPhoneMirror({
  list: async () => {
    // One platform whose tool fails never hides the phones of the other.
    const looks = await Promise.allSettled([connectedPhones('android'), connectedPhones('ios')]);
    const failed = looks.filter(look => look.status === 'rejected');
    if (failed.length === looks.length) throw failed[0].reason;
    const [android, ios] = looks.map(look => look.status === 'fulfilled' ? look.value : []);
    return mirroredPhones({ android, ios, signed: !ios.length || (await signingTeams().catch(() => [])).length > 0 });
  },
  androidStream: (id, emit) => startScreenStream('android', id, emit),
  // Found by the phone the agent was made for: a session still opening has the agent long before its state says which device it uses.
  sessionAgent: id => [...sessionWda.values()].find(({ device, wda }) => device === id && !wda.ended())?.wda,
  createAgent: id => physicalAgent(id),
  agentStream: startMjpegStream,
  mirroringStream: emit => startStillScreen({ emit, interactive: false,
    capture: async () => Buffer.from(await mirroringShot(mirroringApp ??= createMirroring(), 'Para espelhar este iPhone sem uma conta Apple no Xcode', 'Ou entre com a sua conta Apple nos Ajustes do Xcode, na aba Contas.'), 'base64') }),
  post: (deviceId, frame) => process.parentPort.postMessage({ event: 'device.screen', payload: { deviceId, ...frame } }),
  askWindow: request => windowTasks.ask('mirror', request),
});
/** iPhone and Simulator screen: waits while WebDriverAgent is still being built or opened (saying so), then streams; a real failure or the deadline ends it with its cause. */
const startIosScreen = (sessionId, emit) => startControlScreen({ source: () => controls.screenOf(sessionId)(), stream: startMjpegStream, emit, wait: delay });
// Holding the lock makes this core the only owner, so live sessions on disk are orphans.
let agentSocket = null;
let preparedUpdate = null;
let updateState = { step: 'idle' };
const sortedKey = list => [...list].sort().join(',');
/** The name the window shows for a project, read without failing: a broken registration is still named, by its id. */
const projectName = async id => (await listRepositories(dataDir, { withBroken: true }).catch(() => [])).find(entry => entry.id === id)?.manifest?.displayName ?? id;
const lock = acquireRunnerLock(dataDir).then(async held => { await migrateDataDir(dataDir, { lock: held }); await reconcileOrphanSessions(dataDir); await childRegistry.reap(); await installer.recover(); agentSocket = await startAgentSocket({ dataDir, handle: handleAgentRequest, failure: failureOf, onActivity: payload => process.parentPort.postMessage({ event: 'agents.activity', payload }) }).catch(() => null); })
  .then(() => null, error => error);
const codeOf = (error, fallback) => /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : fallback;
// The window learns the core is usable again (first start or after a crash restart).
void lock.then(error => process.parentPort.postMessage({ event: 'core.ready', payload: error ? { code: codeOf(error, 'RUNNER_IO_FAILURE') } : {} }));
// Housekeeping runs once the core is usable and never delays a session: what was unused for 30 days can be rebuilt.
void lock.then(error => { if (!error) setTimeout(() => import('./contexts/housekeeping/application/cache-prune.mjs').then(({ pruneCache }) => pruneCache({ maxAgeDays: 30 })).catch(() => {}).then(cleanAutomatically), 60000).unref(); });
const cleanAutomatically = () => import('./contexts/housekeeping/application/cache-prune.mjs').then(({ autoClean }) => autoClean({ root: dataDir }));
/** A session this core still runs: a released one never gets its log writer back. */
const isLive = sessionId => LIVE_STATES.has(coordinator.get(sessionId)?.state);

// An open log view reads again when told its session wrote something, never on a clock: a burst of lines is one notice per window, a quiet session sends none.
const LOGS_NOTICE_MS = 500;
const logNotices = new Map();
const noticeLogs = sessionId => {
  if (logNotices.has(sessionId)) return;
  logNotices.set(sessionId, setTimeout(() => { logNotices.delete(sessionId); process.parentPort.postMessage({ event: 'logs.appended', payload: { sessionId } }); }, LOGS_NOTICE_MS).unref());
};
onLogAppended(noticeLogs);
// A session started by the CLI is written by another process: the file system tells this core, the same notice and the same window.
void mkdir(path.join(dataDir, 'sessions'), { recursive: true, mode: 0o700 }).then(() => watchSessionLogs({ sessionsDir: path.join(dataDir, 'sessions'), onChange: noticeLogs, owned: sessionId => isLive(sessionId) })).catch(() => {});

const loopLagLimitMs = 1000;
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();
setInterval(() => {
  const lagMs = Math.round(loopDelay.percentile(99) / 1e6);
  loopDelay.reset();
  if (lagMs <= loopLagLimitMs) return;
  void listSessions(dataDir).then(sessions => Promise.all(sessions.filter(session => LIVE_STATES.has(session.state)).map(async session => {
    const { root } = await readSession(dataDir, session.id);
    if (!isLive(session.id)) return;
    await sessionLogStore({ sessionRoot: root, sessionId: session.id })
      .append({ channel: 'runner', severity: 'warn', code: 'CORE_EVENT_LOOP_LAG', message: 'O Runner ficou um tempo sem responder; a máquina pode estar sobrecarregada.', ts: new Date().toISOString() });
  }))).catch(() => {});
}, 10000).unref();
const writes = new Set(['install.run', 'install.cancel', 'install.remove', 'devices.boot', 'devices.create', 'devices.delete', 'device.openOutside', 'device.closeOutside', 'device.restartDevice', 'device.startOver', 'update.prepare', 'update.apply', 'session.rerun', 'session.relink', 'session.verify', 'cache.prune', 'session.remove', 'doctor.install', 'catalog.add', 'catalog.remove', 'contract.save', 'session.plan', 'session.start', 'session.stop', 'process.stopPortOwner', 'settings.set', 'secrets.set', 'secrets.importEnv', 'secrets.exportEnv']);
// A session that is no longer live gives its device back: the helper agent on it stops with the session, however the session ended.
// An estimate is read once for a few seconds and asked again by whoever needs it: the screen measures every group, and a session change makes all of them stale.
const estimates = new Map();
/** An app install or a tool install is running: the toolchain folders and the leftovers are in use. */
const installWorking = async () => installations.size > 0 || (await installer.list()).some(operation => isActiveInstall(operation));
/** Deletes ended sessions the one way everywhere: a session this core holds uncertain is read again by the core itself first, and a start refused in memory goes too. */
async function removeSessionRecords(sessionIds) {
  for (const id of sessionIds) if (isUncertain(coordinator.get(id) ?? {})) await coordinator.verify(id).catch(() => {});
  estimates.clear();
  const result = await (await import('./contexts/housekeeping/application/remove-sessions.mjs')).removeSessions({ sessionIds });
  const listed = new Set([...result.removed, ...result.kept.map(item => item.id)]);
  for (const id of sessionIds) if (!starts.has(id) && starting.delete(id) && !listed.has(id)) result.removed.push(id);
  return result;
}
const ESTIMATE_TTL_MS = 15000;
const estimateCache = groups => {
  const key = JSON.stringify(groups ?? null), hit = estimates.get(key);
  if (hit && Date.now() - hit.at < ESTIMATE_TTL_MS) return hit.result;
  const result = import('./contexts/housekeeping/application/cache-prune.mjs').then(({ pruneCache }) => pruneCache({ groups, dryRun: true, working: installWorking }));
  estimates.set(key, { at: Date.now(), result });
  result.catch(() => estimates.delete(key));
  return result;
};
const battery = createBatteryNotice({ tell: (sessionId, text) => void noticeInSession(sessionId, 'DEVICE_BATTERY_LOW', text), read: async sessionId => {
  const { platform, device } = coordinator.get(sessionId) ?? {};
  if (platform === 'android' && device?.id && !device.id.startsWith('emulator-')) return androidBattery(String(await adbRunner(device.id)(['shell', 'dumpsys', 'battery'])));
  // Only an agent already open is asked: the battery is never a reason to open it on the phone.
  if (platform === 'ios' && isPhysicalIos(device?.id) && (tunnels.has(sessionId) || engaged.has(sessionId))) return iosBattery(await (await sessionWda.get(sessionId)?.wda.ready())?.battery());
  return undefined;
} });
const emitSession = payload => {
  if (CONTROL_STATES.has(payload?.state)) void battery.check(payload.id);
  else if (payload?.state) battery.forget(payload.id);
  estimates.clear();
  if (payload?.state === 'STOPPED') void cleanAutomatically();
  if (['STOPPING', 'STOPPED', 'FAILED'].includes(payload?.state)) { void releasePrepared(payload.id)?.catch(() => {}); sessionWda.delete(payload.id); tunnels.delete(payload.id); engaged.delete(payload.id); agentChoice.delete(payload.id); mirrors.delete(payload.id); origins.delete(payload.id); }
  if (payload?.state && !CONTROL_STATES.has(payload.state)) { wantedScreens.delete(payload.id); stopScreen(payload.id); void controls.drop(payload.id); void inspector.close(payload.id).catch(() => {}); watchedPages.get(payload.id)?.(); watchedPages.delete(payload.id); }
  process.parentPort.postMessage({ event: 'session.changed', payload });
};
/** Starts in the background and answers at once; progress arrives as session.changed events. */
// Accepted sessions are listed from the moment they are accepted, before their first state reaches disk.
const starting = new Map();

/** The intents of the sessions still being accepted, so a second start sees them before they reach the disk. */
const startingIntents = new Map();
/** Identical starts in the same instant share one answer: the check and the launch of a key are one step. */
const pendingStarts = new Map();

/** A session identical to one in progress is not started again: the one in progress is the answer, and `existing` says so. */
async function startSession(intent, planDigest, by = 'person') {
  const { findIdenticalSession, intentKey } = await import('./contexts/sessions/application/identical-session.mjs');
  const key = intentKey(intent);
  const pending = pendingStarts.get(key);
  if (pending) return pending.then(started => ({ ...started, existing: true }));
  const attempt = (async () => {
    const existing = await findIdenticalSession(dataDir, intent, identityContext()).catch(() => null);
    if (existing) return { ...existing, existing: true };
    const { id, ready } = launchSession(intent, planDigest);
    if (by === 'agent') void ready.then(() => startNote(id, intent), () => {});
    return { id, state: 'STARTING' };
  })().finally(() => pendingStarts.delete(key));
  pendingStarts.set(key, attempt);
  return attempt;
}

/** What an identical-session check also looks at: the accepted sessions the disk does not list yet, and the state a live one holds now. */
const identityContext = () => ({ also: [...starting.values()].flatMap(accepted => startingIntents.has(accepted.id)
  ? [{ ...accepted, intent: startingIntents.get(accepted.id) }] : []), liveState: id => coordinator.get(id)?.state });

/** `ready` settles when the session is up (or its start failed); the window follows the same outcome through session.changed. */
function launchSession(intent, planDigest) {
  const sessionId = randomUUID();
  const controller = new AbortController();
  starts.set(sessionId, controller);
  const accepted = { id: sessionId, state: 'STARTING', repositoryId: intent.repositoryId, stage: intent.stage, platform: intent.platform,
    variant: intent.variant ?? '', sourceMode: intent.sourceMode ?? 'local', ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}), createdAt: new Date().toISOString() };
  starting.set(sessionId, accepted);
  startingIntents.set(sessionId, intent);
  emitSession(accepted);
  const ready = new Promise(resolve => setImmediate(resolve)).then(() => coordinator.start(intent, { id: sessionId, planDigest, signal: controller.signal }));
  void ready.then(
    session => { starting.delete(sessionId); emitSession(publicSession(session)); },
    error => {
      const failed = { ...accepted, state: coordinator.get(sessionId)?.state ?? (controller.signal.aborted ? 'STOPPED' : 'FAILED'),
        reason: /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : 'SESSION_START_FAILED' };
      // A start refused before anything was saved stays listed with its reason; a saved session is listed from disk instead.
      starting.set(sessionId, failed);
      emitSession(failed);
    },
  ).finally(() => { starts.delete(sessionId); startingIntents.delete(sessionId); });
  return { id: sessionId, ready };
}

async function planSessionIntent(intent, options = {}) {
  const report = await planner(intent, { secretBridge, ...options });
  if (!report || !['READY', 'BLOCKED', 'INCOMPLETE'].includes(report.status) ||
      !Array.isArray(report.items) || (report.status === 'READY'
        ? typeof report.planDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(report.planDigest)
        : report.planDigest !== null && (typeof report.planDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(report.planDigest)))) {
    throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' });
  }
  const commitSha = report.evidence?.commitSha;
  return { status: report.status, items: report.items, planDigest: report.planDigest, pipeline: report.pipeline ?? null, ...(report.running ? { running: report.running } : {}),
    ...(typeof commitSha === 'string' && /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(commitSha) ? { commitSha } : {}) };
}

let logLimitRead = false;
onSettingsChanged(value => { if (Number.isSafeInteger(value.logMaxBytes)) setLogMaxBytes(value.logMaxBytes); });
/** The session's events the query keeps, oldest first; an accepted session with no folder yet has none. */
async function selectLogs(query) {
  const { sessionId, channel, channels, severity, limit } = query;
  // A session this core runs has its folder under the data dir by construction: no need to read its state just to find it.
  const session = isLive(sessionId) ? { root: path.join(dataDir, 'sessions', sessionId) }
    : await readSession(dataDir, sessionId).catch(error => { if (error?.code === 'SESSION_NOT_FOUND' && starting.has(sessionId)) return null; throw error; });
  if (!session) return [];
  // settings.set keeps the limit current afterwards: the file is read once, not on every poll.
  if (!logLimitRead) { setLogMaxBytes((await getSettings()).logMaxBytes); logLimitRead = true; }
  const wanted = channels ?? (channel ? [channel] : undefined);
  // An event id as `since` or `until` is a place in append order, which the store resolves; a time stays a filter.
  const isMark = (/** @type {string | undefined} */ value) => value !== undefined && Number.isNaN(Date.parse(value));
  const marks = { ...(isMark(query.since) ? { after: query.since } : {}), ...(isMark(query.until) ? { until: query.until } : {}) };
  // With a filter, the limit applies to what matches (what an export of the filtered view contains), not to what is stored.
  const events = await sessionLogStore({ sessionRoot: session.root, sessionId, reader: true })
    .query({ channel: wanted?.length === 1 ? wanted[0] : undefined, severity, ...(isFiltered(query) ? {} : { limit }), ...marks });
  return filterLogs(events.map(event => ({ ...event, id: eventId(event) })), { ...query, ...(marks.after ? { since: undefined } : {}), ...(marks.until ? { until: undefined } : {}) });
}
async function queryLogs(query) {
  const matches = await selectLogs(query);
  if (!query.limit) return matches;
  // After a mark the agent reads forward: the oldest events after it come first.
  return query.since ? matches.slice(0, query.limit) : matches.slice(-query.limit);
}
async function summarizeSessionLogs(query) { return summarizeLogs(await selectLogs({ ...query, limit: undefined })); }

const origins = new Map();
/** The agent reads stacks at the code the person wrote: the session's own server serves the source maps. */
async function withOrigins(sessionId, result) {
  const live = coordinator.get(sessionId);
  const base = live?.serverUrl ?? (live?.port ? `http://127.0.0.1:${live.port}` : undefined);
  if (!base) return result;
  if (!origins.has(sessionId)) origins.set(sessionId, createOriginResolver());
  const resolver = origins.get(sessionId);
  const mapped = async event => event?.detail?.stack?.length ? { ...event, detail: { ...event.detail, stack: await resolver.resolve(event.detail.stack, base) } } : event;
  if (Array.isArray(result)) return Promise.all(result.map(mapped));
  if (result?.initiator?.length) return { ...result, initiator: await resolver.resolve(result.initiator, base) };
  if (result?.consoleErrors) return { ...result, consoleErrors: await Promise.all(result.consoleErrors.map(mapped)) };
  return result;
}

// Agents reach the core over the local socket: same handlers, same payload schemas as the window.
async function handleAgentRequest(channel, payload) {
  if (!(agentValidators[channel] ?? validators[channel] ?? evidencePayloads[channel] ?? controlValidators[channel])?.(payload)) throw Object.assign(new Error(), { code: 'ARGUMENT_INVALID' });
  const [verb, text] = channel === 'session.record' ? (payload.action === 'start' ? ['record_start', 'Começou a gravar o vídeo da tela'] : ['record_stop', 'Parou a gravação do vídeo']) : AGENT_ACTIVITY[channel] ?? [];
  const started = Date.now();
  const note = ok => verb && activityLog(payload.sessionId, { channel: 'activity', severity: ok ? 'info' : 'warn', message: text, ts: new Date().toISOString(),
    detail: { verb, ok, ms: Date.now() - started } }).catch(() => {});
  // Stopping closes the session's log, so its line goes in first.
  if (verb === 'stop') await note(true);
  let result;
  try { result = await handleRequest(channel, payload, 'agent'); } catch (error) { if (verb !== 'stop') await note(false); throw error; }
  if (verb && verb !== 'stop') await note(true);
  if (['logs.query', 'logs.summary', 'session.request'].includes(channel)) result = await withOrigins(payload.sessionId, result);
  // Agents need the device id (Appium, adb) that the window never sees.
  return channel === 'session.list' ? result.map(session => ({ ...session, deviceId: coordinator.get(session.id)?.device?.id })) : result;
}

function failureOf(error) {
  const code = typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{2,100}$/.test(error.code)
    ? error.code : 'RUNNER_IO_FAILURE';
  const prerequisites = Array.isArray(error.details?.prerequisites) ? error.details.prerequisites.map(item => item.code).filter(value => /^[A-Z][A-Z0-9_]{2,79}$/.test(value)) : [];
  return { code, ...(typeof error.details?.reason === 'string' ? { reason: error.details.reason.slice(0, 300) } : {}), ...(typeof error.details?.cause === 'string' ? { cause: error.details.cause.slice(0, 300) } : {}), ...(prerequisites.length ? { prerequisites } : {}), ...(code === 'PROJECT_CONTRACT_INVALID' && error.details?.problem ? { problem: contractProblemText(error.details) } : {}) };
}

// The terminal's own environment is read in the background once, so the first build or fetch finds it ready.
void withLoginEnv();

// From here on the core serves sessions: one stray failure is written down instead of ending all of them. Before this line a failure still ends it, and the window says so.
onStrayError(createStrayErrorLog({ root: dataDir, origin: 'motor' }));

process.parentPort.on('message', async ({ data }) => {
  if (secretBridge.receive(data) || webBridge.receive(data) || lanBridge.receive(data)) return;
  const { id, channel, payload } = data;
  try {
    process.parentPort.postMessage({ id, ok: true, result: await handleRequest(channel, payload) });
  } catch (error) {
    process.parentPort.postMessage({ id, ok: false, error: failureOf(error) });
  }
});

async function handleRequest(channel, payload, by = 'person') {
    if (writes.has(channel)) {
      const error = await lock;
      if (error) throw error;
    }
    let result;
    if (channel === 'doctor.run') result = await execute('doctor', payload, { secretBridge });
    else if (channel === 'session.remove') {
      if (by === 'agent') {
        const known = await listSessions(dataDir);
        const sessions = await Promise.all(payload.sessionIds.map(async id => { const item = known.find(session => session.id === id); return item?.repositoryId ? `${await projectName(item.repositoryId)} (${item.platform})` : id; }));
        actionApprovals.require(`remove_sessions:${sortedKey(payload.sessionIds)}`, payload.confirm, { op: 'remove_sessions', count: payload.sessionIds.length, sessions: sessions.slice(0, 8) });
      }
      result = await removeSessionRecords(payload.sessionIds);
    }
    else if (channel === 'cache.prune') {
      if (by === 'agent') actionApprovals.require(`cache_prune:${sortedKey(payload.groups)}`, payload.confirm, { op: 'cache_prune', groups: payload.groups });
      estimates.clear(); result = await (await import('./contexts/housekeeping/application/cache-prune.mjs')).pruneCache({ groups: payload.groups, working: installWorking, removeRecords: removeSessionRecords }); }
    else if (channel === 'cache.estimate') result = await estimateCache(payload.groups);
    else if (channel === 'files.reveal') result = { path: await (await import('./contexts/projects/application/reveal-path.mjs')).revealablePath(payload.path) };
    else if (channel === 'prerequisites.catalog') result = { prerequisites: await import('./contexts/prerequisites/application/prerequisite-catalog.mjs').then(({ prerequisiteCatalog, prerequisiteLink }) => prerequisiteCatalog.map(item => ({ ...item, installId: prerequisiteLink(item).installId }))) };
    else if (channel === 'doctor.install' && Object.hasOwn(installers, payload?.id)) {
      const { id, version } = payload, key = `${id}:${version ?? ''}`, identity = { id, ...(version ? { version } : {}) };
      if (payload.action === 'cancel') {
        const running = installations.get(key);
        if (running) running.controller.abort();
        result = { ...identity, status: running ? 'cancelling' : 'not-running' };
      } else if (payload.wait && installations.has(key)) result = await installOutcome(key, identity);
      else {
      let acceptLicenses = payload.acceptLicenses === true;
      if (id === 'android-sdk' || id === 'android-emulator') {
        // The license is the person's to accept: an agent gets it only with the code they granted in the window.
        if (by === 'agent') { actionApprovals.require('accept_android_licenses', payload.confirm, { op: 'accept_licenses' }); acceptLicenses = true; }
        else if (!acceptLicenses) throw Object.assign(new Error(), { code: 'ANDROID_LICENSE_NOT_ACCEPTED' });
      }
      // One sdkmanager at a time on the managed SDK.
      if (installations.has(key) || (id.startsWith('android-') && [...installations.keys()].some(running => running.startsWith('android-')))) throw Object.assign(new Error(), { code: 'RUNNER_BUSY' });
      const controller = new AbortController();
      const emit = event => process.parentPort.postMessage({ event: 'doctor.install', payload: { ...identity, ...event } });
      // Progress keeps status 'started'; step and byte counts (or percent) let the window show how far it is.
      const onProgress = ({ step, receivedBytes, totalBytes, percent, detail }) => emit({ status: 'started', step, receivedBytes, totalBytes, percent, detail });
      const outcome = installers[id]({ ...payload, acceptLicenses }, { onProgress, signal: AbortSignal.any([controller.signal, AbortSignal.timeout((id === 'node' ? 10 : 30) * 60 * 1000)]) }).then(
        done => ({ status: installStatus(done) }),
        error => ({ status: controller.signal.aborted ? 'cancelled' : 'failed', code: error.code ?? 'TOOLCHAIN_INSTALL_FAILED' }),
      ).then(done => { emit(done); return done; }).finally(() => installations.delete(key));
      installations.set(key, { controller, outcome });
      result = payload.wait ? await installOutcome(key, identity) : { ...identity, status: 'started' };
      }
    }
    else if (channel === 'catalog.list') result = await listRepositories(undefined, { withBroken: true });
    else if (channel === 'projects.inspect') result = await inspectRepositoryPath(payload.path, payload.ref ?? 'HEAD');
    else if (channel === 'projects.draft') result = await draftProjectContract(payload.path, { app: payload.app });
    else if (channel === 'session.options') { await watchProject(payload.repositoryId); result = await (await import('./contexts/sessions/application/session-options.mjs')).sessionOptions(dataDir, payload); }
    else if (channel === 'session.linkable') result = await (await import('./contexts/sessions/application/project-links.mjs')).linkableProjects(dataDir, payload);
    else if (channel === 'catalog.add') { result = await addRepository(payload.path, dataDir, payload.app); process.parentPort.postMessage({ event: 'catalog.changed', payload: { repositoryId: result.id } }); }
    else if (channel === 'catalog.remove') {
      if (by === 'agent') actionApprovals.require(`remove_project:${payload.id}`, payload.confirm, { op: 'remove_project', project: await projectName(payload.id) });
      projectWatch.remove(payload.id); result = await removeRepository(payload.id);
      if (result.removed) process.parentPort.postMessage({ event: 'catalog.changed', payload: { repositoryId: payload.id } }); }
    else if (channel === 'contract.read') { await watchProject(payload.repositoryId); result = await (await import('./contexts/projects/application/contract-file.mjs')).readProjectContract(payload); }
    else if (channel === 'contract.save') {
      if (by === 'agent') actionApprovals.require(`save_contract:${payload.repositoryId}:${createHash('sha256').update(JSON.stringify(payload.contract)).digest('hex')}`, payload.confirm, { op: 'save_contract', project: await projectName(payload.repositoryId) });
      result = await (await import('./contexts/projects/application/contract-file.mjs')).saveProjectContract(payload);
    }
    else if (channel === 'code.find') result = await (await import('./contexts/sessions/application/code-of-session.mjs')).findCodeFor(payload, { root: dataDir });
    else if (channel === 'git.branches') {
      const { checkoutPath } = await findRepository(dataDir, payload.repositoryId);
      await watchProject(payload.repositoryId);
      const { findCommit, listGitRefs, resolveBranchSource } = await import('./contexts/source/infrastructure/git-sources.mjs');
      // The version a Branch session would run, resolved as the plan does (the remote is asked first), so the screen shows that commit and not a stale local reference.
      if (payload.resolve) {
        const { lastCommit, unpushed, offline } = await resolveBranchSource(payload.repositoryId, checkoutPath, payload.resolve, { fetch: true });
        result = { resolved: { ...lastCommit, unpushed, offline } };
      } else result = payload.find ? { commit: await findCommit(checkoutPath, payload.find) } : await listGitRefs(checkoutPath);
    }
    else if (channel === 'devices.list') result = (await listTargets(payload.platform)).map(device => ({ ...device, view: viewOf({ platform: payload.platform, state: device.state, physical: device.physical }) }));
    // A device's screen with no session: the device is read from the list again (never from the window's say) and offers the screen only when its adapter does.
    else if (channel === 'device.view') {
      const target = (await listTargets(payload.platform)).find(device => device.id === payload.device);
      const view = target ? viewOf({ platform: payload.platform, state: target.state, physical: target.physical }) : { available: false, reason: 'O aparelho não aparece mais na lista.' };
      if (!view.available) throw new RunnerError('VIEW_UNAVAILABLE', { reason: view.reason });
      result = { dataUrl: `data:image/png;base64,${(await captureScreen(payload.platform, payload.device)).toString('base64')}` };
    }
    else if (channel === 'session.match') result = { running: await (await import('./contexts/sessions/application/identical-session.mjs')).findIdenticalSession(dataDir, payload, identityContext()).catch(() => null) };
    else if (channel === 'install.check') result = await installer.check(payload);
    else if (channel === 'install.match') result = await installer.match(payload.intent ? { intent: payload.intent } : { path: payload.path, device: payload.device, androidUser: payload.androidUser });
    else if (channel === 'install.list') result = { operations: (await installer.list()).filter(item => !payload?.operationId || item.id === payload.operationId) };
    else if (channel === 'install.cancel') result = { operation: await installer.cancel(payload.operationId) };
    else if (channel === 'install.remove') result = await installer.remove(payload.operationIds);
    else if (channel === 'install.run') {
      // A file an agent names is the person's to allow: an app lands on the device only with the code they granted in the window.
      if (by === 'agent' && payload.path) actionApprovals.require(`install_file:${payload.device}:${payload.path}`, payload.confirm, { op: 'install_file', app: path.basename(payload.path), device: payload.device });
      const operation = await installer.create(payload.intent ? { intent: payload.intent } : { path: payload.path, device: payload.device, androidUser: payload.androidUser });
      result = { operationId: operation.id, operation };
    }
    else if (channel === 'devices.boot') result = await coordinator.bootDevice(payload.platform, payload.device);
    else if (channel === 'devices.models') result = await virtualDeviceChoices(payload.platform);
    else if (channel === 'devices.create') result = await createVirtualDevice(payload.platform, { model: payload.model, system: payload.system });
    else if (channel === 'devices.delete') result = await deleteVirtualDevice(payload.platform, payload.device);
    // The device comes from the live session, never from the renderer. An emulator that restarts ends its screen stream by itself; the window connects again when it answers.
    else if (channel === 'device.openOutside') result = await coordinator.openDeviceOutside(payload.sessionId, { restart: payload.restart });
    else if (channel === 'device.closeOutside') result = await coordinator.closeDeviceOutside(payload.sessionId, { restart: payload.restart });
    else if (channel === 'device.restartDevice') result = await coordinator.restartDevice(payload.sessionId);
    else if (channel === 'device.startOver') {
      if (by === 'agent') actionApprovals.require(`start_over:${payload.sessionId}`, payload.confirm, { op: 'start_over', sessionId: payload.sessionId, ...(coordinator.get(payload.sessionId)?.device?.name ? { device: coordinator.get(payload.sessionId).device.name } : {}) });
      result = await coordinator.startOver(payload.sessionId);
    }
    else if (channel === 'artifact.reveal') result = { file: (await readReceipt(dataDir, payload.sessionId)).file };
    else if (channel === 'artifact.screenshot') {
      const shot = async (/** @type {string} */ file) => readFile(await ownedPath(dataDir, file, { existing: true }));
      const latest = async () => {
        const directory = `artifacts/${payload.sessionId}/captures`;
        const names = (await readdir(await ownedPath(dataDir, directory, { existing: true }))).filter(name => name.endsWith('.png')).sort();
        return shot(`${directory}/${names.at(-1)}`);
      };
      const png = await shot(`artifacts/${payload.sessionId}/screen.png`).catch(() => null)
        ?? (coordinator.get(payload.sessionId) ? (await evidence.view(payload.sessionId).catch(() => null))?.dataUrl : null)
        ?? await latest().catch(() => null);
      if (!png) throw Object.assign(new Error(), { code: 'SCREENSHOT_UNAVAILABLE' });
      result = { dataUrl: typeof png === 'string' ? png : `data:image/png;base64,${png.toString('base64')}` };
    }
    else if (channel === 'mirror.phones') result = await phoneMirror.phones();
    else if (channel === 'mirror.control') result = await phoneMirror.control(payload);
    else if (channel === 'task.done') { windowTasks.done(payload); result = {}; }
    else if (channel === 'device.stream' && payload.deviceId) {
      if (payload.action === 'start') await phoneMirror.start(payload.deviceId); else phoneMirror.stop(payload.deviceId);
      result = { streaming: payload.action === 'start' };
    }
    else if (channel === 'device.stream' || channel === 'device.powerOff') {
      // The device comes from the live session, never from the renderer.
      const live = coordinator.get(payload.sessionId);
      if (!live?.device?.id || !['RUNNING', 'APP_READY'].includes(live.state)) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
      if (channel === 'device.powerOff') { await powerOffEmulator(live.device.id); result = { sent: true }; }
      else if (payload.action === 'stop') { wantedScreens.delete(payload.sessionId); stopScreen(payload.sessionId); result = { streaming: false }; }
      else {
        stopScreen(payload.sessionId);
        // Reconectar starts the control again at once: the attempt in progress is let go in the background, never waited for.
        if (payload.retry) { void releasePrepared(payload.sessionId)?.catch(() => {}); void controls.drop(payload.sessionId); }
        await beginScreen(payload.sessionId, live);
        result = { streaming: true };
      }
    }
    // The window only looks: it never starts the iPhone agent, which the agent's own first call does.
    else if (channel === 'device.capabilities') {
      // `retry` starts the control again from nothing (the build the device agent needs is kept), so a stuck or refused control never needs the session to be rerun.
      if (payload.retry) { assertControllable(payload.sessionId); void releasePrepared(payload.sessionId)?.catch(() => {}); void controls.drop(payload.sessionId); }
      result = by === 'agent' || payload.open || payload.retry ? controlOf(payload.sessionId, by, Boolean(payload.retry)).capabilities() : controls.peek(payload.sessionId)?.capabilities() ?? { state: 'idle' };
      const unlit = ['android', 'ios'].includes(coordinator.get(payload.sessionId)?.platform) && !engaged.has(payload.sessionId);
      if (unlit && result.state !== 'idle') result = { ...result, state: by === 'agent' ? 'off' : 'idle', reason: agentChoice.get(payload.sessionId) === false ? 'O controle pelo agente foi desligado nesta sessão pela pessoa: peça para ligar "Controle pelo agente".' : 'O controle pelo agente está desligado nesta sessão: a primeira ação em device_observe ou device_act liga sozinha.' };
      // Whether the device is shown outside the Runner now (and what the window can do about it) costs adb and process reads: only a caller that asks for `window` pays for it.
      const window = payload.window ? await coordinator.deviceWindow(payload.sessionId).catch(() => undefined) : undefined;
      if (window) result = { ...result, window };
      const charge = payload.window && by === 'agent' && result.state === 'ready' ? await battery.of(payload.sessionId) : undefined;
      if (charge) result = { ...result, battery: charge };
    }
    else if (channel === 'device.agentControl') {
      assertControllable(payload.sessionId);
      if (payload.enabled === true) { agentChoice.set(payload.sessionId, true); if (engage(payload.sessionId)) await restartIosScreen(payload.sessionId); }
      else if (payload.enabled === false) { agentChoice.set(payload.sessionId, false); void disengage(payload.sessionId); await restartIosScreen(payload.sessionId); }
      result = await agentControl(payload.sessionId);
    }
    else if (channel === 'device.observe') {
      const { sessionId, screenshot, ...options } = payload;
      const control = controlOf(sessionId, by);
      result = { ...await control.observe(options), ...(screenshot ? { screenshot: await control.screenshot() } : {}) };
    }
    else if (channel === 'device.act') { const { sessionId, action, ...args } = payload; assertPersonMayTouch(sessionId, by, action, args); result = await actingOf(sessionId, by).send(action, args, { by }); screens.get(sessionId)?.wake?.(); }
    else if (channel === 'device.flow') { const { sessionId, steps } = payload;
      // Asked again at each step: the person may turn the agent's control off, or stop the session, in the middle.
      result = await runFlow({ send: (op, args) => actingOf(sessionId, by).send(op, args, { by }), wait: args => controlOf(sessionId, by).wait(args), observe: options => controlOf(sessionId, by).observe(options) }, steps);
      screens.get(sessionId)?.wake?.();
    }
    else if (channel === 'device.touch') { const { sessionId, phase, x, y } = payload; assertPersonMayTouch(sessionId, by); await controlOf(sessionId).touch({ phase, x, y }); screens.get(sessionId)?.wake?.(); result = {}; }
    else if (channel === 'device.operate') { const { sessionId, kind, op, ...args } = payload; result = await actingOf(sessionId, by, false).operate(kind, op, args, { by, confirmed: by === 'person' }); }
    else if (channel === 'inspector.open') result = await inspector.open(payload.sessionId);
    else if (channel === 'inspector.close') { await inspector.close(payload.sessionId); result = { closed: true }; }
    else if (channel === 'inspector.dom') result = await inspector.dom(payload);
    else if (channel === 'inspector.storage') result = await inspector.storage(payload);
    else if (channel === 'inspector.store') result = await inspector.store(payload);
    else if (channel === 'inspector.sources') result = await inspector.sources(payload);
    else if (channel === 'inspector.pause') result = inspector.pause(payload);
    else if (channel === 'inspector.pick') result = await inspector.pick(payload);
    else if (channel === 'inspector.performance') result = await inspector.performance(payload);
    else if (channel === 'device.location') {
      assertControllable(payload.sessionId);
      const live = coordinator.get(payload.sessionId);
      result = await currentLocation({ platform: live?.platform, ...(live?.platform === 'android' && live.device?.id ? { adb: adbRunner(live.device.id) } : {}),
        ...(live?.platform === 'web' ? { evaluate: expression => webBridge.command(payload.sessionId, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, false, true) } : {}) });
    }
    else if (channel === 'session.page') result = await pageState(payload.sessionId);
    else if (channel === 'session.navigate') result = await navigateSession(payload);
    else if (channel === 'device.viewport') {
      // "Janela inteira" (and only it) fills the monitor's work area; any other size gives the window back before the page is sized, so "fit" reads the real room.
      if (payload.window) await webBridge.command(payload.sessionId, 'Runner.window', { mode: payload.window });
      result = await controlOf(payload.sessionId).operate('environment', payload.reset ? 'viewport_reset' : 'viewport', { params: payload.params }, { by }); }
    else if (channel === 'device.approve') {
      const approvals = payload.sessionId ? controls.peek(payload.sessionId) : actionApprovals;
      if (!approvals) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
      result = payload.allow ? approvals.grant(payload.id) : approvals.deny(payload.id);
    }
    else if (channel === 'device.wait') { const { sessionId, ...args } = payload; result = await controlOf(sessionId, by).wait(args); }
    else if (channel === 'recording.check' || channel === 'recording.append' || channel === 'recording.save') {
      const directory = await ownedPath(dataDir, 'recordings');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      if (channel === 'recording.save') { result = { file: recordingFiles.get(payload.id) }; recordingFiles.delete(payload.id); const video = ['mp4', 'webm'].includes(payload.extension), withSteps = video && windowSteps.delete(payload.sessionId);
        if (!result.file) { if (withSteps) stepRecorder.drop(payload.sessionId); if (video && payload.sessionId) evidence.windowEnded(payload.sessionId); throw Object.assign(new Error(), { code: 'RECORDING_EMPTY' }); }
        if (withSteps) stepRecorder.end(payload.sessionId);
        const written = withSteps ? await stepRecorder.save(payload.sessionId, result.file).catch(() => undefined) : undefined;
        if (written) result = { ...result, steps: written };
        // The file is already saved: failing to join the evidence never costs it.
        if (payload.sessionId && ['mp4', 'webm', 'png'].includes(payload.extension)) await evidence.keep(payload.sessionId, [result.file, ...(written ? [written] : [])]).catch(() => void noticeInSession(payload.sessionId, 'EVIDENCE_COPY_FAILED', `O arquivo ${path.basename(result.file)} está salvo na pasta de gravações, mas não entrou na evidência desta sessão. Anexe-o à parte.`)); }
      else {
        // A video never takes the disk below what builds and the system need; a screenshot or a log file only has to fit.
        const video = channel === 'recording.check' || ['mp4', 'webm'].includes(payload.extension);
        const noRoom = saveRoomError({ free: await freeBytesOf(directory), bytes: payload.bytes?.byteLength ?? 0, video });
        if (noRoom) throw Object.assign(new Error(), { code: noRoom });
        if (channel === 'recording.check') { if (payload.sessionId) { if (evidence.recordingNow(payload.sessionId)) throw Object.assign(new Error(), { code: 'RECORDING_ALREADY_RUNNING' }); windowSteps.delete(payload.sessionId); if (payload.steps) { windowSteps.add(payload.sessionId); await stepRecorder.start(payload.sessionId).catch(() => {}); } else stepRecorder.drop(payload.sessionId); } result = { ok: true }; }
        else {
          if (!recordingFiles.has(payload.id)) recordingFiles.set(payload.id, await newRecordingFile(payload));
          await appendFile(recordingFiles.get(payload.id), payload.bytes, { mode: 0o600 });
          result = { ok: true };
        }
      }
    }
    else if (channel === 'session.plan') result = await planSessionIntent(payload);
    else if (channel === 'session.verify') {
      if (isUncertain(coordinator.get(payload.sessionId) ?? {})) await coordinator.verify(payload.sessionId);
      result = await verifySession(dataDir, payload.sessionId);
      emitSession(result);
    }
    else if (channel === 'session.rerun') {
      // Same choices as the finished session, through a fresh plan: nothing stale is reused.
      const { state } = await readSession(dataDir, payload.sessionId);
      if (!state?.intent) throw new RunnerError('RERUN_UNAVAILABLE');
      const plan = await planSessionIntent(state.intent);
      result = plan.status === 'READY' ? { started: await startSession(state.intent, plan.planDigest, by) }
        : { started: null, status: plan.status, blockers: [...new Set(plan.items.filter(item => !['ok', 'warn'].includes(item.status)).map(item => item.message).filter(Boolean))].slice(0, 5) };
    }
    else if (channel === 'session.start') {
      result = await startSession(payload.intent, payload.planDigest, by);
    }
    else if (channel === 'session.list') {
      // The saved counters date from when the app opened; the live route knows what the device asked since.
      const stored = (await listSessions(dataDir)).filter(session => !session.install).map(session => publicSession({ ...session, ...Object.fromEntries(['deviceRequests', 'deviceLastRequestAt', 'remoteRequests'].map(key => [key, coordinator.get(session.id)?.[key] ?? session[key]])) }));
      result = [...[...starting.values()].filter(accepted => !stored.some(session => session.id === accepted.id)), ...withLinkUsers(stored)];
    }
    else if (channel === 'session.share') {
      if (by === 'agent' && payload.enabled) requireCondition(['RUNNING', 'APP_READY'].includes(coordinator.get(payload.sessionId)?.state), 'SESSION_NOT_LIVE');
      if (by === 'agent' && payload.enabled) actionApprovals.require(`share_session:${payload.sessionId}`, payload.confirm, { op: 'share_session', project: await projectName(coordinator.get(payload.sessionId)?.repositoryId) });
      if (!payload.enabled) { await shares.stop(payload.sessionId); result = { sessionId: payload.sessionId, enabled: false }; }
      else result = { sessionId: payload.sessionId, enabled: true, ...await shares.start(coordinator.get(payload.sessionId), () => ['RUNNING', 'APP_READY'].includes(coordinator.get(payload.sessionId)?.state)) };
    }
    else if (channel === 'process.stopPortOwner' && by === 'agent') {
      const owner = await portOwner(payload.port);
      const conflict = owner ? await fixedPortConflict(dataDir, payload.port) : null;
      if (!owner) result = { port: payload.port, free: true };
      else if (conflict?.action?.kind === 'stop-session') result = { port: payload.port, session: conflict.action.sessionId, message: conflict.message };
      else if (protectedPortOwner(payload.port, owner)) throw new RunnerError('PORT_OWNER_PROTECTED');
      else {
        actionApprovals.require(`stop_port:${payload.port}:${owner.pid}`, payload.confirm, { op: 'stop_port', port: payload.port, program: owner.name });
        result = await stopPortOwner(payload.port, owner.pid);
      }
    }
    else if (channel === 'process.stopPortOwner') result = await stopPortOwner(payload.port, payload.pid);
    else if (channel === 'session.relink') {
      await coordinator.relink(payload.sessionId, payload.repositoryId, payload.source, payload.reason);
      result = publicSession(coordinator.get(payload.sessionId));
      emitSession(result);
    }
    else if (channel === 'session.stop') {
      // Providers stop only when asked, and only the ones this session links and nobody else still uses.
      const alsoStop = await checkedAlsoStop(dataDir, payload.sessionId, payload.alsoStop ?? []);
      stopScreen(payload.sessionId);
      await controls.drop(payload.sessionId);
      await evidence.stopAll(payload.sessionId);
      await shares.stop(payload.sessionId);
      const controller = starts.get(payload.sessionId);
      if (controller) controller.abort(new DOMException(STOPPED_BY_YOU, 'AbortError'));
      if (controller) result = { id: payload.sessionId, state: 'STOPPING' };
      else if (coordinator.get(payload.sessionId)) {
        void coordinator.stop(payload.sessionId, { byYou: true }).then(
          session => emitSession(publicSession(session)),
          () => emitSession({ id: payload.sessionId, state: coordinator.get(payload.sessionId)?.state ?? 'STOPPING', reason: 'PROCESS_STOP_FAILED' }),
        );
        result = { id: payload.sessionId, state: 'STOPPING' };
      }
      else result = publicSession(await stopSession(dataDir, payload.sessionId));
      emitSession(result);
      for (const id of alsoStop) await handleRequest('session.stop', { sessionId: id });
    }
    else if (channel === 'session.appReady') {
      // Internal: sent by Electron main after its browser probe, never exposed to the renderer.
      result = publicSession(await coordinator.markAppReady(payload.sessionId, payload));
      emitSession(result);
    }
    else if (channel === 'session.observe') {
      // Internal: sent by Electron main from the Runner's browser window, never exposed to the renderer.
      await coordinator.recordObserved(payload.sessionId, payload.events);
      result = { recorded: true };
    }
    else if (channel === 'logs.query') result = await queryLogs(payload);
    else if (channel === 'logs.summary') result = await summarizeSessionLogs(payload);
    else if (channel === 'session.request') result = await readRequest((await readSession(dataDir, payload.sessionId)).root, payload.id);
    else if (channel === 'session.requestExport') await exportBody((await readSession(dataDir, payload.sessionId)).root, payload.id, payload.part, payload.path);
    else if (channel === 'agents.activity') result = agentSocket?.activity() ?? { active: false, sessions: [] };
    else if (channel === 'agents.profile') result = { recorded: await recordClaudeProfile(dataDir, payload?.configDir) };
    else if (channel === 'session.capture') {
      // The person who left the control off chose that: the capture button does not switch it on.
      const live = coordinator.get(payload.sessionId);
      if (by === 'person' && live?.platform === 'ios' && isPhysicalIos(live.device?.id) && !engaged.has(payload.sessionId)) throw new RunnerError('IPHONE_CONTROL_OFF');
      result = await evidence.capture(payload.sessionId);
    }
    else if (channel === 'session.record') result = payload.action === 'start' ? await evidence.recordStart(payload.sessionId, { withSteps: payload.steps === true }) : await evidence.recordStop(payload.sessionId);
    else if (channel === 'session.evidence') result = await evidence.evidence(payload.sessionId, payload);
    else if (channel === 'core.shutdown') { await agentSocket?.close(); agentSocket = null; await evidence.stopAll(); phoneMirror.stopAll(); for (const sessionId of [...screens.keys()]) stopScreen(sessionId); for (const controller of starts.values()) controller.abort(); await shares.stopAll(); await coordinator.stopAll(); await controls.dropAll(); await releaseParkedAgents(); await closeLogStores(); await childRegistry.reap(); result = { stopped: true }; }
    else if (channel === 'settings.get') result = { ...await getSettings(), ...(payload?.signingTeams ? { signingTeams: await signingTeams().catch(() => []) } : {}) };
    else if (channel === 'settings.set') result = await setSettings(payload);
    else if (channel === 'secrets.set') { await secretBridge.set(payload.scope, payload.key, payload.value); result = { saved: true }; }
    else if (['secrets.importEnv', 'secrets.exportEnv'].includes(channel)) {
      // The variables of the version on screen, exactly as a session of that version would see them.
      const { repositoryId, stage, path: file, ...selection } = payload;
      const { contract: document, version } = await (await import('./contexts/projects/application/contract-file.mjs')).readProjectContract({ repositoryId, ...selection });
      requireCondition(document, 'CONFIG_INVALID');
      const contract = withProjectFields(await loadConfigurationContract(repositoryId), document, { owns: true });
      if (channel === 'secrets.importEnv') result = await importEnvFile({ contract, stage, secretBridge, file });
      else {
        const { text, count, skipped } = await exportEnvText({ contract, stage, secretBridge });
        await mkdir(await ownedPath(dataDir, 'exports'), { recursive: true, mode: 0o700 });
        const target = await ownedPath(dataDir, `exports/${[repositoryId, version.branch ?? version.sha?.slice(0, 12), stage].filter(Boolean).join('-').replace(/[^\w.-]/g, '-')}.env`);
        await writeFile(target, text, { mode: 0o600 });
        result = { file: target, count, skipped };
      }
    }
    else if (channel === 'secrets.reveal') result = { value: await secretBridge.get(payload.scope, payload.key) ?? '' };
    else if (channel === 'update.check') {
      const updates = await import('./contexts/updates/application/updates.mjs');
      result = await updates.checkForUpdate({ install: await updates.readInstall() });
    }
    else if (channel === 'update.status') result = updateState;
    else if (channel === 'update.prepare') {
      // Builds in the background; progress and the outcome arrive as update.progress events.
      const updates = await import('./contexts/updates/application/updates.mjs');
      const install = await updates.readInstall(), { version } = payload;
      // The same version already being prepared keeps going: asking again changes nothing and must not read as a busy failure.
      if (updates.preparingNow(updateState, version)) return { version, status: 'started' };
      updateState = { version, step: 'starting' };
      const progress = value => { updateState = { version, ...value }; process.parentPort.postMessage({ event: 'update.progress', payload: { version, ...value } }); };
      void updates.prepareUpdate({ install, version, onProgress: value => { if (value.step !== 'ready') progress(value); } }).then(
        prepared => { preparedUpdate = prepared; progress({ step: 'ready' }); },
        error => progress({ step: 'failed', code: codeOf(error, 'UPDATE_PREPARE_FAILED') }));
      result = { version, status: 'started' };
    }
    else if (channel === 'update.apply') {
      // Swaps in the background, like prepare: the outcome arrives as update.progress ('applied' or 'failed'), so no deadline can turn a slow disk into a false error.
      const updates = await import('./contexts/updates/application/updates.mjs');
      const install = await updates.readInstall();
      const running = starts.size > 0 || (await listSessions(dataDir)).some(session => LIVE_STATES.has(session.state));
      if (by === 'agent') {
        requireCondition(preparedUpdate, 'UPDATE_NOT_PREPARED');
        actionApprovals.require('apply_update', payload.confirm, { op: 'apply_update', version: updateState.version });
      }
      const progress = value => { updateState = { version: updateState.version, ...value }; process.parentPort.postMessage({ event: 'update.progress', payload: value }); };
      void updates.applyUpdate({ preparedApp: preparedUpdate?.preparedApp, install, running }).then(
        done => { preparedUpdate = null; progress({ step: 'applied', installedVersion: done.installedVersion }); },
        error => progress({ step: 'failed', code: codeOf(error, 'UPDATE_APPLY_FAILED') }));
      result = { status: 'started' };
    }
    else if (channel === 'secrets.status' && payload?.repositoryId) {
      const manifest = await loadRepositoryManifest(payload.repositoryId);
      const contract = await loadConfigurationContract(payload.repositoryId);
      const { status } = await resolveConfiguration({ manifest, contract, selection: payload, secretBridge, env: {} });
      result = { fields: status };
    }
    else throw Object.assign(new Error(), { code: 'COMMAND_INVALID' });
    return result;
}
