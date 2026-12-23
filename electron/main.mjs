// @ts-check
import { execFile } from '../src/shared/process/child.mjs';
import { claudeProfiles } from '../src/contexts/agents/infrastructure/claude-profiles.mjs';
import { app, BrowserWindow, dialog, ipcMain, powerSaveBlocker, protocol, safeStorage, screen, session, shell, systemPreferences, utilityProcess } from 'electron';
import path from 'node:path';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dataDir, userDataDir } from '../src/shared/files/paths.mjs';
import { STRAY_ERRORS_FILE, createStrayErrorLog, onStrayError } from '../src/shared/process/stray-errors.mjs';
import { timeouts } from '../src/shared/domain/ipc-timeouts.mjs';
import { channels } from './ipc-channels.mjs';
import { validators } from './ipc-schemas.mjs';
import { createSecretStore } from '../src/contexts/settings/infrastructure/secrets.mjs';
import { handleCoreSecrets } from './core-secrets.mjs';
import { probeAppReady } from './probe.mjs';
import { createWakeLock } from './wake-lock.mjs';
import { openSessionBrowser } from './session-browser.mjs';
import { createSessionWindows } from './session-windows.mjs';
import { handleWebCommand } from './web-control.mjs';
import { handleLanConnect } from './lan-relay.mjs';
import { createWebRecorder } from './web-recorder.mjs';
import { startResolvingProxy } from '../src/contexts/device-route/infrastructure/resolving-proxy.mjs';
import { runtimeOptions } from './runtime-options.mjs';
import { APP_CSP, createAppProtocolHandler } from './local-app-protocol.mjs';
import { prerequisiteCatalog } from '../src/contexts/prerequisites/application/prerequisite-catalog.mjs';
import { installAppMenu } from './app-menu.mjs';
import { minSize, restoreWindowState, trackWindowState, windowStateFile } from './window-state.mjs';
import { agentInstallUrls, createAgentConnections } from './agent-connections.mjs';
import { createCopilotoInstall } from './copiloto-install.mjs';
import { resolveAgentTarget } from './agent-target.mjs';
import { ANDROID_IDENTITY_COMMAND, accessUrls, androidIdentity, createAgentAccess, createIphoneReader } from './agent-access.mjs';
import { signingTeams } from '../src/contexts/devices/infrastructure/ios/signing-team.mjs';
import { createDeviceWatch } from '../src/contexts/devices/infrastructure/device-watch.mjs';
import { androidTool } from '../src/contexts/toolchain/infrastructure/android-sdk.mjs';
import { readDeviceEvidence } from '../src/contexts/devices/infrastructure/device-evidence.mjs';

// Same address as the terms link in the install dialog.
const androidLicenseUrl = 'https://developer.android.com/studio/terms';
const curatedLinks = new Set([...prerequisiteCatalog.flatMap(item => [item.installUrl, item.configureUrl]).filter(Boolean), ...Object.values(agentInstallUrls), ...Object.values(accessUrls), androidLicenseUrl]);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Electron's own answer to an unexpected error is a box with the program's internals. With the window open the Runner writes it down and goes on; before that there is nothing to go on with.
let opened = false, shuttingDown = false;
const recordStray = createStrayErrorLog({ root: dataDir, origin: 'janela' });
onStrayError(error => {
  recordStray(error);
  // Closing while the page still opens interrupts it: that is the person leaving, not a failure to open.
  if (opened || shuttingDown) return;
  dialog.showErrorBox('O Mobile Runner não abriu', /** @type {any} */ (error)?.message === 'DATA_DIR_INVALID'
    ? `A pasta de dados do Runner não pode ser usada: ${dataDir}. Ela e as pastas dentro dela precisam ser pastas comuns, não atalhos para outro lugar.`
    : `Feche o Runner e abra de novo. Se continuar, reinstale: seus projetos e sessões ficam guardados. O motivo está em ${path.join(dataDir, STRAY_ERRORS_FILE)}.`);
  app.exit(1);
});
let agentTargetPromise;
const agentTarget = () => agentTargetPromise ??= resolveAgentTarget({ dataDir, appPath: app.isPackaged ? process.env.APPIMAGE ?? process.execPath : undefined }).catch(error => { agentTargetPromise = undefined; throw error; });
const profiles = () => claudeProfiles(dataDir);
const agentConnections = createAgentConnections({ target: agentTarget, profiles });
const webRecorder = createWebRecorder({ BrowserWindow, dataDir });
const copiloto = createCopilotoInstall({ source: path.join(root, 'copiloto'), dataDir, version: JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version, target: agentTarget, profiles });
const execFileText = (file, args, timeout = 60_000) => new Promise(resolve => execFile(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? null : String(stdout).trim())));
const adbPath = () => androidTool('adb').catch(() => null);
const deviceWatch = createDeviceWatch({ adb: adbPath,
  iphones: createIphoneReader(execFileText, { onChange: () => { if (deviceWatch.watching()) void deviceWatch.refresh(); } }),
  simulators: async () => { const text = await execFileText('/usr/bin/xcrun', ['simctl', 'list', 'devices', 'booted', '--json']); return text ? Object.values(JSON.parse(text).devices ?? {}).flat().map(device => device.udid).sort() : null; },
  identity: async serial => { const file = await adbPath(); return file ? androidIdentity(await execFileText(file, ['-s', serial, 'shell', ANDROID_IDENTITY_COMMAND], 10_000)) : null; } });
const agentAccess = createAgentAccess({ watch: deviceWatch, openSettings: url => shell.openExternal(url), evidence: () => readDeviceEvidence(dataDir),
  signingTeam: async () => process.platform === 'darwin' ? (await signingTeams()).length > 0 : undefined,
  screenRecording: () => { const status = process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'unknown'; return status === 'unknown' ? undefined : status === 'granted'; } });
let stopAccessWatch;
let stopDevicesWatch;
const runtime = runtimeOptions({ packaged: app.isPackaged, root });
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
let window; let core; let nextId = 0; let quitConfirmed = false;
const appBase = runtime.devServerUrl ? `${new URL(runtime.devServerUrl).origin}/` : 'runner://app/';
const activeShares = new Map();
const shareVersions = new Map();
const revokeShare = id => { activeShares.delete(id); shareVersions.set(id, (shareVersions.get(id) ?? 0) + 1); };
const restartTimes = [];
const recordIpcFailure = (channel, startedAt, code) => console.error(`[runner-ipc] channel=${channel} durationMs=${Date.now() - startedAt} code=${code}`);

const ipcError = (code, prerequisites = [], problem, reason, cause) => new Error(JSON.stringify({ code, prerequisites, ...(typeof problem === 'string' ? { problem: problem.slice(0, 600) } : {}), ...(typeof reason === 'string' ? { reason: reason.slice(0, 300) } : {}), ...(typeof cause === 'string' ? { cause: cause.slice(0, 300) } : {}) }));
const isAppUrl = url => typeof url === 'string' && url.startsWith(appBase);
const isLoopback = url => /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\//.test(url);
const allowedPermission = (contents, permission, details) => contents === window?.webContents &&
  details.isMainFrame && isAppUrl(details.requestingUrl) && ['media', 'display-capture', 'clipboard-sanitized-write'].includes(permission);
const configurePermissions = target => {
  target.setPermissionRequestHandler((contents, permission, callback, details) => callback(allowedPermission(contents, permission, details)));
  target.setPermissionCheckHandler((contents, permission, _origin, details) => allowedPermission(contents, permission, details));
};
app.on('web-contents-created', (_event, contents) => {
  configurePermissions(contents.session);
  const probe = contents.session === session.fromPartition('mr-app-probe');
  contents.setWindowOpenHandler(({ url }) => {
    if (contents === window?.webContents && isLoopback(url) && openInSessionBrowser(url)) return { action: 'deny' };
    if (contents === window?.webContents && (isLoopback(url) || curatedLinks.has(url) ||
      [...activeShares.values()].some(share => share.url === url && share.expiresAt > Date.now()))) void shell.openExternal(url);
    else if (sessionContents.has(contents) && /^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (sessionContents.has(contents) ? !/^https?:\/\//.test(url) : !(probe ? isLoopback(url) : contents === window?.webContents && isAppUrl(url))) event.preventDefault();
  });
});
const pending = new Map();
// Web sessions open in a Runner window that records the app's console and requests while the session runs.
const liveWebSessions = new Map();
const webSessionUrls = new Map();
const sessionContents = new WeakSet();
/** @type {(message: object) => void} */
let toRendererNow = () => {};
const sessionWindows = createSessionWindows({ create: (id, url) => {
  const child = core;
  const browser = openSessionBrowser({ sessionId: id, url, BrowserWindow,
    notify: state => toRendererNow({ event: 'inspector.state', payload: { sessionId: id, state } }),
    send: payload => { if (core === child) child.postMessage({ id: `observe-${id}`, channel: 'session.observe', payload }); },
    forward: payload => { if (core === child) child.postMessage({ channel: 'web.event', payload }); } });
  sessionContents.add(browser.window.webContents);
  return browser;
} });
const closeSessionBrowser = id => sessionWindows.close(id);
// The agent drives the session's page through its window, opened when needed and only once it finished loading the session's URL.
const controlWindow = id => {
  const url = webSessionUrls.get(id);
  if (!url) return null;
  const browser = sessionWindows.ensure(id, url);
  browser.ensureControl();
  return browser.ready() ? browser.window : null;
};
function openInSessionBrowser(url) {
  const id = liveWebSessions.get(new URL(url).origin);
  if (!id || !core) return false;
  sessionWindows.show(id, url);
  return true;
}
const probed = new Set();
const wakeLock = createWakeLock(powerSaveBlocker);
// The display never sleeps in the middle of a presentation: it stays on while a phone is mirrored.
const displayLock = createWakeLock(powerSaveBlocker, 'prevent-display-sleep');
// One tunnel serves every probe: they share the mr-app-probe partition, so its proxy setting is shared too.
let probeTunnel;
const probeProxy = () => probeTunnel ??= startResolvingProxy().catch(error => { probeTunnel = undefined; throw error; });
// One Runner per data directory: a second launch brings the open window forward instead of failing with RUNNER_BUSY.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus(); });
app.whenReady().then(async () => {
  const csp = runtime.devServerUrl
    ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src http://127.0.0.1:*; frame-ancestors 'none'"
    : APP_CSP;
  protocol.handle('runner', createAppProtocolHandler(path.join(root, 'dist')));
  configurePermissions(session.defaultSession);
  configurePermissions(session.fromPartition('mr-app-probe'));
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => callback(isAppUrl(details.url) ? { responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [csp] } } : {}));
  const secrets = createSecretStore({ root: dataDir, safeStorage });
  // The core keeps emitting while quitting (session shutdown); the window may already be destroyed by then.
  const toRenderer = message => { if (window && !window.isDestroyed()) window.webContents.send('runner:event', message); };
  toRendererNow = toRenderer;
  const startCore = restarted => {
    const child = utilityProcess.fork(runtime.coreEntry, [], { serviceName: 'mobile-runner-core', env: { ...process.env, MR_DATA_DIR: dataDir } });
    core = child;
    if (restarted) child.once('spawn', () => toRenderer({ event: 'core.restarted' }));
    child.on('error', () => {}); // Electron emits exit after a fatal V8 error.
    child.on('exit', () => {
      if (core !== child) return;
      core = null; wakeLock.clear(); displayLock.clear(); liveWebSessions.clear(); webSessionUrls.clear(); for (const id of sessionWindows.ids()) closeSessionBrowser(id); activeShares.clear(); shareVersions.clear(); probed.clear();
      for (const call of pending.values()) { clearTimeout(call.timer); call.reject(ipcError('CORE_EXITED')); }
      pending.clear();
      if (shuttingDown) return;
      toRenderer({ event: 'core.exited' });
      const now = Date.now();
      while (restartTimes.length && now - restartTimes[0] >= 60000) restartTimes.shift();
      if (restartTimes.length < 3) { restartTimes.push(now); startCore(true); } else toRenderer({ event: 'core.stopped' });
    });
    child.on('message', message => {
    if (handleCoreSecrets(message, { secrets, core: child }) || handleLanConnect(message, { core: child }) || handleWebCommand(message, { open: controlWindow, recorder: webRecorder, peek: id => { const browser = sessionWindows.get(id); return browser?.ready() ? browser.window : null; }, core: child, inspect: (id, on) => { if (on) controlWindow(id); sessionWindows.get(id)?.inspect(on); } })) return;
    if (message.id == null && message.event === 'device.evidence') {
      // Written by the core, unknown to the watch: say it to the open Agents screen.
      if (stopAccessWatch) void agentAccess.status().then(status => toRenderer({ event: 'agents.access', payload: status }), () => {});
      return;
    }
    if (message.id == null) {
      toRenderer(message);
      // The new app is in place: restart into it once the window has shown the new version.
      if (message.event === 'update.progress' && message.payload?.step === 'applied') setTimeout(() => { quitConfirmed = true; app.relaunch(); app.quit(); }, 1500);
      if (message.event === 'device.screen' && message.payload?.kind === 'end' && message.payload.deviceId) displayLock.note({ id: message.payload.deviceId, state: 'STOPPED' });
      const live = message.event === 'session.changed' ? message.payload : null;
      if (live) wakeLock.note(live);
      if (live && !['RUNNING', 'APP_READY'].includes(live.state)) { revokeShare(live.id); closeSessionBrowser(live.id); }
      if (live?.platform === 'web' && typeof live.serverUrl === 'string' && ['RUNNING', 'APP_READY'].includes(live.state)) {
        try { liveWebSessions.set(new URL(live.serverUrl).origin, live.id); webSessionUrls.set(live.id, live.serverUrl); } catch { /* an address that is not a URL is not opened */ }
      } else if (live) { webSessionUrls.delete(live.id); for (const [origin, id] of liveWebSessions) if (id === live.id) liveWebSessions.delete(origin); }
      // APP_READY needs a real browser: only main can open a BrowserWindow, so the probe runs here once per session.
      if (live?.state === 'RUNNING' && live.readiness === 'HTTP_READY' && live.serverUrl && !probed.has(live.id)) {
        probed.add(live.id);
        void probeAppReady({ url: live.serverUrl, timeoutMs: 180000 }, { BrowserWindow, proxy: probeProxy })
          .then(result => { if (core === child) child.postMessage({ id: `probe-${live.id}`, channel: 'session.appReady', payload: { sessionId: live.id, ...result } }); });
      }
      return;
    }
    const call = pending.get(message.id); if (!call) return;
    clearTimeout(call.timer); pending.delete(message.id);
    if (!message.ok) recordIpcFailure(call.channel, call.startedAt, message.error?.code ?? 'CORE_FAILURE');
    message.ok ? call.resolve(message.result) : call.reject(ipcError(message.error?.code ?? 'CORE_FAILURE', message.error?.prerequisites ?? [], message.error?.problem, message.error?.reason, message.error?.cause));
    });
  };
  startCore(false);
  // Privileged calls come only from the app's own top frame; any other page (probe windows, navigations) gets nothing.
  const fromApp = event => event.sender === window?.webContents && event.senderFrame === event.sender.mainFrame &&
    typeof event.senderFrame?.url === 'string' && event.senderFrame.url.startsWith(appBase);
  for (const channel of channels) ipcMain.handle(channel, async (event, payload) => {
    try {
    if (!fromApp(event)) throw ipcError('IPC_SENDER_REJECTED');
    if (!validators[channel](payload)) throw ipcError('ARGUMENT_INVALID');
    if (channel === 'app.relaunch') { quitConfirmed = true; app.relaunch(); app.quit(); return { relaunching: true }; }
    if (channel === 'secrets.status' && payload.scope) return { keys: await secrets.status(payload.scope) };
    if (channel === 'files.pick') { const { filePaths } = await dialog.showOpenDialog(window, payload.extensions ? { properties: ['openFile'], filters: [{ name: payload.extensions.map(extension => `.${extension}`).join(', '), extensions: payload.extensions }] } : { properties: payload.kind === 'directory' ? ['openDirectory'] : ['openFile', 'multiSelections', 'showHiddenFiles'] }); return { paths: filePaths }; }
    if (channel === 'session.requestSave') {
      if (!core || shuttingDown) throw ipcError('CORE_EXITED');
      const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: `${payload.id}-${payload.part}` });
      if (canceled || !filePath) return { saved: false };
      await new Promise((resolve, reject) => {
        const id = ++nextId; const startedAt = Date.now();
        const timer = setTimeout(() => { pending.delete(id); recordIpcFailure('session.requestExport', startedAt, 'CORE_TIMEOUT'); reject(ipcError('CORE_TIMEOUT')); }, 30000);
        pending.set(id, { resolve, reject, timer, channel: 'session.requestExport', startedAt });
        try { core.postMessage({ id, channel: 'session.requestExport', payload: { sessionId: payload.sessionId, id: payload.id, part: payload.part, path: filePath } }); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
      });
      return { saved: true };
    }
    if (channel === 'agents.status') return agentConnections.status();
    if (channel === 'agents.connect') return agentConnections.connect(payload.agent);
    if (channel === 'agents.disconnect') return agentConnections.disconnect(payload.agent);
    if (channel === 'copiloto.status') return copiloto.status();
    if (channel === 'copiloto.install' || channel === 'copiloto.remove') {
      // The CLI's own words travel as the reason; the screen shows them under the message for the code.
      try { return await (channel === 'copiloto.install' ? copiloto.install() : copiloto.remove()); } catch (error) { throw ipcError(error?.code ?? 'CORE_FAILURE', [], undefined, error?.details?.reason); }
    }
    if (channel === 'agents.access') { if (deviceWatch.watching()) void agentAccess.refresh(); return agentAccess.status(); }
    if (channel === 'agents.grant') return agentAccess.grant(payload.id);
    if (channel === 'devices.watch') {
      // The screens that list devices are told when a phone is plugged in or out; nothing watches while none is open.
      // The new subscription is made before the old one is let go, so a screen that only changes platform does not stop the watching in between.
      const previous = stopDevicesWatch;
      stopDevicesWatch = payload.on ? deviceWatch.subscribe(() => toRenderer({ event: 'devices.changed' }), payload.platforms ?? ['android', 'ios']) : undefined;
      previous?.();
      return { watching: payload.on };
    }
    if (channel === 'agents.watch') {
      // The tab asks to be told while it is on screen; nothing watches the phones otherwise.
      if (payload.on) stopAccessWatch ??= agentAccess.subscribe(status => toRenderer({ event: 'agents.access', payload: status }));
      else { stopAccessWatch?.(); stopAccessWatch = undefined; }
      return { watching: payload.on };
    }
    if (!core || shuttingDown) throw ipcError('CORE_EXITED');
    if (channel === 'session.share' || channel === 'session.stop') revokeShare(payload.sessionId);
    const shareVersion = shareVersions.get(payload?.sessionId);
    return await new Promise((resolve, reject) => {
      const id = ++nextId; const startedAt = Date.now();
      const timer = setTimeout(() => { pending.delete(id); recordIpcFailure(channel, startedAt, 'CORE_TIMEOUT'); reject(ipcError('CORE_TIMEOUT')); }, timeouts[channel] ?? 30000);
      pending.set(id, { resolve, reject, timer, channel, startedAt });
      try { core.postMessage({ id, channel, payload }); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    }).finally(() => { if (channel === 'recording.save' && ['mp4', 'webm'].includes(payload.extension) && window && !window.isDestroyed()) window.webContents.setBackgroundThrottling(true); }).then(async result => {
      if (channel === 'session.share') {
        const expiresAt = Date.parse(result.expiresAt);
        if (shareVersions.get(payload.sessionId) === shareVersion && result.enabled && typeof result.url === 'string' && Number.isFinite(expiresAt) && expiresAt > Date.now()) activeShares.set(payload.sessionId, { url: result.url, expiresAt });
      }
      // The core resolves the artifact path inside dataDir; only the main process may open Finder.
      // While it records, the window keeps painting even covered or minimized: a video never freezes on the last picture.
      if (channel === 'recording.check' || (channel === 'recording.append' && ['mp4', 'webm'].includes(payload.extension))) window?.webContents.setBackgroundThrottling(false);
      if (channel === 'device.stream' && payload.deviceId) displayLock.note({ id: payload.deviceId, state: result.streaming ? 'RUNNING' : 'STOPPED' });
      if (channel === 'files.reveal') { shell.showItemInFolder(result.path); return { revealed: true }; }
      if (channel === 'artifact.reveal') { shell.showItemInFolder(result.file); return { revealed: true }; }
      if (channel === 'recording.save') return { name: path.basename(result.file), folder: path.dirname(result.file), file: result.file, ...(result.steps ? { steps: path.basename(result.steps) } : {}) };
      return result;
    });
    } catch (error) {
      try { const envelope = JSON.parse(error?.message); if (typeof envelope.code === 'string' && Array.isArray(envelope.prerequisites)) throw error; }
      catch (parsed) { if (parsed === error) throw error; }
      throw ipcError(/^[A-Z][A-Z0-9_]{2,79}$/.test(error?.message ?? '') ? error.message : 'CORE_FAILURE');
    }
  });
  installAppMenu('Mobile Runner');
  const stateFile = windowStateFile(electronData);
  const { maximized, fullScreen, ...bounds } = restoreWindowState(stateFile, screen.getAllDisplays().map(display => display.workArea));
  window = new BrowserWindow({ ...bounds, ...minSize, show: false, webPreferences: { preload: path.join(root, 'electron/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  trackWindowState(window, stateFile);
  if (maximized) window.maximize();
  if (fullScreen) window.setFullScreen(true);
  window.once('ready-to-show', () => window.show());
  window.on('close', event => { if (!confirmQuit()) event.preventDefault(); });
  // The session windows belong to the main window: closing it leaves none behind keeping the app alive.
  window.on('closed', () => { window = null; for (const id of sessionWindows.ids()) closeSessionBrowser(id); });
  if (runtime.devServerUrl) await window.loadURL(runtime.devServerUrl);
  else await window.loadURL('runner://app/index.html');
  opened = true;
  // The registered command never changes; refresh points the launcher at this version and repairs an outdated registration.
  // An instance on another data folder (a test or proof run) must not repoint the person's Claude at that folder.
  if (dataDir === userDataDir) {
    void agentConnections.refresh().catch(error => console.error(`[runner-agents] refresh failed code=${error?.code ?? 'UNKNOWN'}`));
    void copiloto.refresh().catch(error => console.error(`[runner-copiloto] refresh failed code=${error?.code ?? 'UNKNOWN'}`));
  }
});
app.on('window-all-closed', () => { stopAccessWatch?.(); stopAccessWatch = undefined; stopDevicesWatch?.(); stopDevicesWatch = undefined; app.quit(); });
/** Closing the Runner stops every session and the app running in it: with one in progress the person confirms once, by the window's X or by quitting. */
function confirmQuit() {
  const running = wakeLock.count();
  if (quitConfirmed || shuttingDown || !running) return true;
  const options = { type: /** @type {const} */ ('warning'), buttons: ['Cancelar', 'Fechar e parar'], defaultId: 0, cancelId: 0, message: running === 1 ? 'Há uma sessão em andamento.' : `Há ${running} sessões em andamento.`, detail: 'Fechar o Runner para as sessões e o app que roda nelas.' };
  quitConfirmed = (window && !window.isDestroyed() ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options)) === 1;
  return quitConfirmed;
}
// Ask the core to stop live sessions before Electron tears it down (bounded wait).
app.on('before-quit', event => {
  if (shuttingDown) return;
  if (!confirmQuit()) { event.preventDefault(); return; }
  if (!core) { shuttingDown = true; return; }
  shuttingDown = true;
  event.preventDefault();
  // A recording in progress keeps what it captured.
  void webRecorder.stopAll();
  // Stopping every session takes seconds (servers, devices, linked projects): the windows go at once and the stop finishes out of sight, still bounded.
  for (const open of BrowserWindow.getAllWindows()) if (!open.isDestroyed()) open.hide();
  const id = ++nextId;
  const done = () => { const call = pending.get(id); if (call) clearTimeout(call.timer); pending.delete(id); app.quit(); };
  pending.set(id, { resolve: done, reject: done, timer: setTimeout(done, 20000) });
  core.postMessage({ id, channel: 'core.shutdown', payload: {} });
});
