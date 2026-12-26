// @ts-check
import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, protocol, safeStorage, screen, session, shell, systemPreferences, utilityProcess } from 'electron';
import path from 'node:path';
import { mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startResolvingProxy } from '../../src/contexts/device-route/infrastructure/dns/resolving-proxy.mjs';
import { prerequisiteCatalog } from '../../src/contexts/prerequisites/application/catalog/prerequisite-catalog.mjs';
import { createSecretStore } from '../../src/contexts/settings/infrastructure/secrets.mjs';
import { timeouts } from '../../src/shared/domain/timing/ipc-timeouts.mjs';
import { dataDir, userDataDir } from '../../src/shared/files/paths/paths.mjs';
import { createStrayErrorLog, onStrayError } from '../../src/shared/process/failures/stray-errors.mjs';
import { STRAY_ERRORS_FILE } from '../../src/shared/process/failures/stray-errors.constants.mjs';
import { createActiveShares } from '../sharing/active-shares.mjs';
import { accessUrls } from '../agents/access/report/agent-access.mjs';
import { agentInstallUrls } from '../agents/connections/agent-connections.mjs';
import { createAgentServices } from '../agents/connections/agent-services.mjs';
import { installAppMenu } from '../windows/menu/app-menu.mjs';
import { createCoreCalls } from '../core/core-calls.mjs';
import { createCoreProcess } from '../core/core-process.mjs';
import { handleCoreSecrets } from '../core/core-secrets.mjs';
import { DEV_CSP } from '../protocol/dev-csp.constants.mjs';
import { channels } from '../ipc/channels/ipc-channels.mjs';
import { asIpcError, ipcError } from '../ipc/channels/ipc-error.mjs';
import { validators } from '../ipc/validation/ipc-schemas.mjs';
import { handleLanConnect } from '../sharing/lan-relay.mjs';
import { createAppProtocolHandler } from '../protocol/local-app-protocol.mjs';
import { APP_CSP } from '../protocol/local-app-protocol.constants.mjs';
import { createPageGuard } from '../windows/guard/page-guard.mjs';
import { probeAppReady } from '../web-sessions/probe/probe.mjs';
import { runtimeOptions } from './runtime-options.mjs';
import { openSessionBrowser } from '../web-sessions/browser/session-browser.mjs';
import { createWakeLock } from '../power/wake-lock.mjs';
import { handleWebCommand } from '../web-sessions/control/web-control.mjs';
import { createWebRecorder } from '../web-sessions/recording/web-recorder.mjs';
import { createWebSessions } from '../web-sessions/sessions/web-sessions.mjs';
import { createWindowCalls } from '../windows/calls/window-calls.mjs';
import { minSize, restoreWindowState, trackWindowState, windowStateFile } from '../windows/size/window-state.mjs';
import { isRunning } from '../../src/shared/domain/sessions/states/session-states.mjs';
import { PROBE_PARTITION, PROBE_TIMEOUT_MS, UPDATED_NOTICE_MS } from './main.constants.mjs';
import { ANDROID_TERMS_URL } from '../../src/shared/domain/devices/android-terms.constants.mjs';

const curatedLinks = new Set([...prerequisiteCatalog.flatMap(item => [item.installUrl, item.configureUrl]).filter(Boolean), ...Object.values(agentInstallUrls), ...Object.values(accessUrls), ANDROID_TERMS_URL]);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** @type {any} */
let window;
let opening = true, quitConfirmed = false;

// Electron's own answer to an unexpected error is a box with the program's internals. With the window open the Runner writes it down and goes on; before that there is nothing to go on with.
const recordStray = createStrayErrorLog({ root: dataDir, origin: 'janela' });
onStrayError(error => {
  recordStray(error);
  // Closing while the page still opens interrupts it: that is the person leaving, not a failure to open.
  if (!opening) return;
  dialog.showErrorBox('O Mobile Runner não abriu', /** @type {any} */ (error)?.message === 'DATA_DIR_INVALID'
    ? `A pasta de dados do Runner não pode ser usada: ${dataDir}. Ela e as pastas dentro dela precisam ser pastas comuns, não atalhos para outro lugar.`
    : `Feche o Runner e abra de novo. Se continuar, reinstale: seus projetos e sessões ficam guardados. O motivo está em ${path.join(dataDir, STRAY_ERRORS_FILE)}.`);
  app.exit(1);
});

// Chromium profiles/cache follow the same owner-controlled data root as sessions and secrets.
if (!path.isAbsolute(dataDir)) throw new Error('DATA_DIR_INVALID');
const electronData = path.join(dataDir, 'electron');
const sessionData = path.join(electronData, 'sessions');
for (const directory of [dataDir, electronData, sessionData]) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (realpathSync(directory) !== path.resolve(directory)) throw new Error('DATA_DIR_INVALID');
}
app.setPath('userData', electronData);
app.setPath('sessionData', sessionData);
protocol.registerSchemesAsPrivileged([{ scheme: 'runner', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

const runtime = runtimeOptions({ packaged: app.isPackaged, root });
const appBase = runtime.devServerUrl ? `${new URL(runtime.devServerUrl).origin}/` : 'runner://app/';
// The core keeps emitting while quitting (session shutdown); the window may already be destroyed by then.
const emit = (/** @type {object} */ message) => { if (window && !window.isDestroyed()) window.webContents.send('runner:event', message); };
const relaunch = () => { quitConfirmed = true; app.relaunch(); app.quit(); };

const wakeLock = createWakeLock(powerSaveBlocker);
// The display never sleeps in the middle of a presentation: it stays on while a phone is mirrored.
const displayLock = createWakeLock(powerSaveBlocker, 'prevent-display-sleep');
const shares = createActiveShares();
const webRecorder = createWebRecorder({ BrowserWindow, dataDir });
const probed = new Set();
const core = createCoreProcess({ timeouts, emit, onMessage: fromCore,
  fork: () => utilityProcess.fork(runtime.coreEntry, [], { serviceName: 'mobile-runner-core', env: { ...process.env, MR_DATA_DIR: dataDir } }),
  onExit: () => { for (const kept of [wakeLock, displayLock, webSessions, shares, probed]) kept.clear(); } });
const webSessions = createWebSessions({ open: (/** @type {string} */ id, /** @type {string} */ url) => {
  const child = core.current();
  return openSessionBrowser({ sessionId: id, url, BrowserWindow,
    notify: state => emit({ event: 'inspector.state', payload: { sessionId: id, state } }),
    send: payload => core.tell(child, { id: `observe-${id}`, channel: 'session.observe', payload }),
    forward: payload => core.tell(child, { channel: 'web.event', payload }) });
} });
const agents = createAgentServices({ root, dataDir, appPath: app.isPackaged ? process.env.APPIMAGE ?? process.execPath : undefined,
  openSettings: url => shell.openExternal(url), screenStatus: () => systemPreferences.getMediaAccessStatus('screen'), lookWireless: () => core.request('devices.nearby', {}) });
const guard = createPageGuard({ appBase, mainContents: () => window?.webContents, probeSession: () => session.fromPartition(PROBE_PARTITION),
  isSessionPage: webSessions.owns, showSession: url => Boolean(core.current()) && webSessions.show(url),
  mayOpen: url => curatedLinks.has(url) || shares.allows(url), openExternal: url => shell.openExternal(url) });
const secrets = createSecretStore({ root: dataDir, safeStorage });
const windowCalls = createWindowCalls({ window: () => window, dialog, secrets, core, agents, emit, relaunch });
const callCore = createCoreCalls({ window: () => window, shell, core, shares, displayLock });
// One tunnel serves every probe: they share a partition, so its proxy setting is shared too.
/** @type {ReturnType<typeof startResolvingProxy> | undefined} */
let probeTunnel;
const probeProxy = () => probeTunnel ??= startResolvingProxy().catch(error => { probeTunnel = undefined; throw error; });

/** APP_READY needs a real browser: only the window's process can open one, so the check runs here once per session. */
function checkAppReady(/** @type {any} */ live, /** @type {any} */ child) {
  if (live.state !== 'RUNNING' || live.readiness !== 'HTTP_READY' || !live.serverUrl || probed.has(live.id)) return;
  probed.add(live.id);
  void probeAppReady({ url: live.serverUrl, timeoutMs: PROBE_TIMEOUT_MS }, { BrowserWindow, proxy: probeProxy })
    .then(result => core.tell(child, { id: `probe-${live.id}`, channel: 'session.appReady', payload: { sessionId: live.id, ...result } }));
}

function sessionChanged(/** @type {any} */ live, /** @type {any} */ child) {
  wakeLock.note(live);
  if (!isRunning(live)) shares.revoke(live.id);
  webSessions.note(live);
  checkAppReady(live, child);
}

/** What the core says on its own: requests for what only this process can do, and the news of the sessions. */
function fromCore(/** @type {any} */ message, /** @type {any} */ child) {
  if (handleCoreSecrets(message, { secrets, core: child }) || handleLanConnect(message, { core: child })
    || handleWebCommand(message, { open: webSessions.control, recorder: webRecorder, peek: webSessions.peek, core: child, inspect: webSessions.inspect })) return;
  if (message.id != null) return;
  const { event, payload } = message;
  if (event === 'device.evidence') { windowCalls.evidenceChanged(); return; }
  emit(message);
  // The new app is in place: restart into it once the window has shown the new version.
  if (event === 'update.progress' && payload?.step === 'applied') setTimeout(relaunch, UPDATED_NOTICE_MS);
  if (event === 'device.screen' && payload?.kind === 'end' && payload.deviceId) displayLock.note({ id: payload.deviceId, state: 'STOPPED' });
  if (event === 'session.changed') sessionChanged(payload, child);
}

for (const channel of channels) ipcMain.handle(channel, async (event, payload) => {
  try {
    if (!guard.fromApp(event)) throw ipcError('IPC_SENDER_REJECTED');
    if (!validators[channel](payload)) throw ipcError('ARGUMENT_INVALID');
    return await (windowCalls.answers(channel, payload) ? windowCalls.answer(channel, payload) : callCore(channel, payload));
  } catch (error) { throw asIpcError(error); }
});

async function openWindow() {
  const stateFile = windowStateFile(electronData);
  const { maximized, fullScreen, ...bounds } = restoreWindowState(stateFile, screen.getAllDisplays().map(display => display.workArea));
  window = new BrowserWindow({ ...bounds, ...minSize, show: false, webPreferences: { preload: path.join(root, 'electron/app/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  trackWindowState(window, stateFile);
  if (maximized) window.maximize();
  if (fullScreen) window.setFullScreen(true);
  window.once('ready-to-show', () => window.show());
  window.on('close', (/** @type {any} */ event) => { if (!confirmQuit()) event.preventDefault(); });
  // The session windows belong to the main window: closing it leaves none behind keeping the app alive.
  window.on('closed', () => { window = null; webSessions.closeWindows(); });
  await window.loadURL(runtime.devServerUrl ?? 'runner://app/index.html');
  opening = false;
}

/** The registered command never changes; refresh points the launcher at this version and repairs an outdated registration. */
function refreshAgents() {
  // An instance on another data folder (a test or proof run) must not repoint the person's Claude at that folder.
  if (dataDir !== userDataDir) return;
  const failed = (/** @type {string} */ part) => (/** @type {any} */ error) => console.error(`[runner-${part}] refresh failed code=${error?.code ?? 'UNKNOWN'}`);
  void agents.connections.refresh().catch(failed('agents'));
  void agents.copiloto.refresh().catch(failed('copiloto'));
}

/** Closing the Runner stops every session and the app running in it: with one in progress the person confirms once, by the window's X or by quitting. */
function confirmQuit() {
  const running = wakeLock.count();
  if (quitConfirmed || core.leaving() || !running) return true;
  const options = { type: /** @type {const} */ ('warning'), buttons: ['Cancelar', 'Fechar e parar'], defaultId: 0, cancelId: 0, message: running === 1 ? 'Há uma sessão em andamento.' : `Há ${running} sessões em andamento.`, detail: 'Fechar o Runner para as sessões e o app que roda nelas.' };
  quitConfirmed = (window && !window.isDestroyed() ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 1;
  return quitConfirmed;
}

app.on('web-contents-created', (_event, contents) => guard.watch(contents));
// One Runner per data directory: a second launch brings the open window forward instead of failing with RUNNER_BUSY.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus(); });
app.whenReady().then(async () => {
  const csp = runtime.devServerUrl ? DEV_CSP : APP_CSP;
  protocol.handle('runner', createAppProtocolHandler(path.join(root, 'dist')));
  guard.permissions(session.defaultSession);
  guard.permissions(session.fromPartition(PROBE_PARTITION));
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback(guard.isApp(details.url) ? { responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } } : {}));
  core.start();
  installAppMenu('Mobile Runner');
  await openWindow();
  refreshAgents();
});
app.on('window-all-closed', () => { windowCalls.stopWatching(); app.quit(); });
// Ask the core to stop live sessions before Electron tears it down (bounded wait).
let stopping = false;
app.on('before-quit', event => {
  // Asked again while the sessions still stop (a second Cmd+Q, or the last window going): quitting now would cut the stop in the middle.
  if (stopping) { event.preventDefault(); return; }
  if (core.leaving()) return;
  if (!confirmQuit()) { event.preventDefault(); return; }
  opening = false;
  const stopped = core.shutdown();
  if (!stopped) return;
  stopping = true;
  event.preventDefault();
  // A recording in progress keeps what it captured.
  void webRecorder.stopAll();
  // Stopping every session takes seconds (servers, devices, linked projects): the windows go at once and the stop finishes out of sight, still bounded.
  for (const open of BrowserWindow.getAllWindows()) if (!open.isDestroyed()) open.hide();
  void stopped.then(() => { stopping = false; app.quit(); });
});
