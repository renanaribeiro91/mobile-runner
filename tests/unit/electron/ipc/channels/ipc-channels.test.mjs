import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import ts from 'typescript';
import { channels } from '../../../../../electron/ipc/channels/ipc-channels.mjs';
import * as errorMessagesModule from '../../../../../src/shared/domain/errors/error-messages.mjs';

const runnerErrorConstants = await import('../../../../../ui/src/shared/runner/constants/runner-error.constants.ts');

test('sandboxed preload accepts exactly the main process channels', async () => {
  let bridge; let whitelist;
  const calls = [];
  class CaptureSet extends Set { constructor(values) { super(values); whitelist = [...values]; } }
  vm.runInNewContext(readFileSync(new URL('../../../../../electron/app/preload.cjs', import.meta.url), 'utf8'), {
    Set: CaptureSet,
    require: () => ({ contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { invoke: channel => { calls.push(channel); }, on() {}, off() {}, setMaxListeners() {} } }),
  });
  assert.deepEqual(whitelist, channels);
  for (const channel of channels) await bridge.invoke(channel, {});
  assert.deepEqual(calls, channels);
  await assert.rejects(bridge.invoke('remote.list', {}));
  await assert.rejects(bridge.invoke('core.shutdown', {}));
  assert.deepEqual(calls, channels);
});

test('error decoder reads the envelope and falls back to CORE_FAILURE', () => {
  const source = readFileSync(new URL('../../../../../ui/src/shared/runner/model/runner-error.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, require: name => name.includes('constants') ? runnerErrorConstants : errorMessagesModule });
  const decode = value => JSON.parse(JSON.stringify(exports.errorOf(value)));
  assert.deepEqual(decode(`Error invoking remote method 'session.plan': Error: {"code":"TOOLCHAIN_UNAVAILABLE","prerequisites":["NODE_REQUIRED"]}`), { code: 'TOOLCHAIN_UNAVAILABLE', prerequisites: ['NODE_REQUIRED'] });
  assert.deepEqual(decode(`Error: Error invoking remote method 'session.plan': Error: {"code":"CORE_EXITED","prerequisites":[]}`), { code: 'CORE_EXITED', prerequisites: [] });
  assert.deepEqual(decode("Error invoking remote method 'session.plan': Error: TOOLCHAIN_UNAVAILABLE NODE_REQUIRED"), { code: 'CORE_FAILURE', prerequisites: [] });
  assert.equal(decode('unrecognized').code, 'CORE_FAILURE');
  assert.ok(exports.messageFor('CORE_EXITED'));
});

test('main rejects pending work on exit, limits restarts and restricts security handlers', async () => {
  const app = new EventEmitter(); const exits = []; const boxes = []; const recorded = []; let stray;
  Object.assign(app, { isPackaged: true, setPath() {}, requestSingleInstanceLock: () => true, whenReady: () => Promise.resolve(), quit() {}, exit: code => exits.push(code) });
  const handlers = new Map(); const children = []; const opened = []; const events = []; const webCommands = [];
  const makeSession = () => ({ webRequest: { onHeadersReceived(fn) { this.handler = fn; } },
    setPermissionRequestHandler(fn) { this.request = fn; }, setPermissionCheckHandler(fn) { this.check = fn; },
    setDisplayMediaRequestHandler(fn) { this.display = fn; } });
  const defaultSession = makeSession(); const probe = makeSession();
  const session = { defaultSession, fromPartition: () => probe };
  let win;
  class BrowserWindow extends EventEmitter {
    constructor() { super(); win = this; this.webContents = new EventEmitter(); Object.assign(this.webContents, {
      session: defaultSession, mainFrame: { url: 'runner://app/index.html' }, send: (_channel, event) => events.push(event),
      setWindowOpenHandler(fn) { this.open = fn; },
    }); app.emit('web-contents-created', {}, this.webContents); }
    loadURL() { return Promise.resolve(); }
    show() {}
    isDestroyed() { return Boolean(this.destroyed); }
  }
  const utilityProcess = { fork: () => { const child = new EventEmitter(); child.postMessage = message => { child.last = message; }; children.push(child); return child; } };
  const source = readFileSync(new URL('../../../../../electron/app/main.mjs', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '').replace('import.meta.url', "'file:///fake/electron/app/main.mjs'");
  const dialog = { showErrorBox: (title, text) => boxes.push([title, text]) }; let running = 0;
  // The pieces are the real ones: only Electron, the disk and the network are stand-ins.
  const pieces = Object.assign({}, ...await Promise.all(['sharing/active-shares', 'core/core-calls', 'core/core-process', 'ipc/channels/ipc-error', 'windows/guard/page-guard', 'web-sessions/sessions/web-sessions', 'windows/calls/window-calls'].map(name => import(`../../../../../electron/${name}.mjs`))));
  const ctx = { ...await import('../../../../../electron/app/main.constants.mjs'), PROBE_PARTITION: 'mr-app-probe', startedByRunner: () => false, ...await import('../../../../../src/shared/domain/devices/android-terms.constants.mjs'), STRAY_ERRORS_FILE: 'erros.log', createStrayErrorLog: () => error => recorded.push(error), onStrayError: handle => { stray = handle; }, app, BrowserWindow, desktopCapturer: {}, dialog, ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} }, safeStorage: {}, session,
    shell: { openExternal: url => { opened.push(url); }, showItemInFolder() {}, openPath: async () => '' }, utilityProcess,
    path: (await import('node:path')).default, prepareDataFolder: dir => ({ electronData: `${dir}/electron`, sessionData: `${dir}/electron/sessions` }), createAppReadyCheck: () => ({ note() {}, clear() {} }), fileURLToPath: (await import('node:url')).fileURLToPath,
    dataDir: '/fake/data', userDataDir: '/fake/data', timeouts: (await import('../../../../../src/shared/domain/timing/ipc-timeouts.mjs')).timeouts, channels, validators: Object.fromEntries(channels.map(channel => [channel, () => true])),
    createSecretStore: () => ({}), handleCoreSecrets: () => false, handleLanConnect: () => false,
    handleWebCommand: (message, options) => { if (message.channel !== 'web.command') return false; webCommands.push([message, options]); return true; },
    runtimeOptions: () => ({ coreEntry: '/fake/core' }), APP_CSP: "default-src 'self'", createAppProtocolHandler() {},
    prerequisiteCatalog: [], agentInstallUrls: {}, accessUrls: {}, VERSION_GUIDES: {}, createWebRecorder: () => ({ stopAll: async () => {} }), process, URL, setTimeout, clearTimeout, console,
    screen: { getAllDisplays: () => [] }, installAppMenu() {}, minSize: {}, restoreWindowState: () => ({ width: 1280, height: 800 }),
    trackWindowState() {}, windowStateFile: () => '/fake/window.json',
    createWakeLock: () => ({ note() {}, clear() {}, count: () => running }), powerSaveBlocker: { start: () => 1, stop() {}, isStarted: () => false },
    createAgentServices: () => ({ devices: { watching: () => false }, access: {}, connections: { refresh: async () => {} }, copiloto: { refresh: async () => {} } }), DEV_CSP: '', ...pieces };
  vm.runInNewContext(source, ctx);
  stray(new Error('DATA_DIR_INVALID'));
  assert.match(boxes[0][1], /\/fake\/data/); assert.deepEqual(exits, [1]);
  await new Promise(resolve => setImmediate(resolve));
  stray(new Error('solto'));
  assert.equal(recorded.length, 2); assert.equal(boxes.length, 1); assert.deepEqual(exits, [1]);
  const sender = { sender: win.webContents, senderFrame: win.webContents.mainFrame };
  const pending = handlers.get('session.plan')(sender, {});
  const rejected = assert.rejects(pending, error => JSON.parse(error.message).code === 'CORE_EXITED');
  children[0].emit('exit', 1); await rejected;
  assert.equal(children.length, 2); assert.equal(events.at(-1).event, 'core.exited');
  children[1].emit('spawn'); assert.equal(events.at(-1).event, 'core.restarted');
  const eventsBefore = events.length;
  children[1].emit('message', { id: 'w1', channel: 'web.command', payload: {} });
  assert.equal(webCommands.length, 1);
  assert.equal(webCommands[0][1].core, children[1]);
  assert.equal(webCommands[0][1].open('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), null, 'sem sessão web viva não há janela para controlar');
  assert.equal(events.length, eventsBefore);
  assert.equal(defaultSession.check(win.webContents, 'display-capture', '', { isMainFrame: true, requestingUrl: 'runner://app/index.html' }), true);
  assert.equal(defaultSession.check(win.webContents, 'clipboard-sanitized-write', '', { isMainFrame: true, requestingUrl: 'runner://app/index.html' }), true);
  assert.equal(defaultSession.check(win.webContents, 'clipboard-read', '', { isMainFrame: true, requestingUrl: 'runner://app/index.html' }), false);
  assert.equal(defaultSession.check(win.webContents, 'geolocation', '', { isMainFrame: true, requestingUrl: 'runner://app/index.html' }), false);
  assert.equal(probe.check(), false);
  assert.equal(defaultSession.check(win.webContents, 'media', '', { isMainFrame: false, requestingUrl: 'runner://app/index.html' }), false);
  assert.equal(defaultSession.check(win.webContents, 'media', '', { isMainFrame: true, requestingUrl: 'http://evil/' }), false);
  let headers;
  defaultSession.webRequest.handler({ url: 'http://localhost:1234/', responseHeaders: {} }, value => { headers = value; });
  assert.equal(headers.responseHeaders, undefined);
  defaultSession.webRequest.handler({ url: 'runner://app/index.html', responseHeaders: {} }, value => { headers = value; });
  assert.ok(headers.responseHeaders['Content-Security-Policy']);
  let blocked = false;
  win.webContents.emit('will-navigate', { preventDefault: () => { blocked = true; } }, 'http://evil/');
  assert.equal(blocked, true);
  const share = handlers.get('session.share')(sender, { sessionId: 's', enabled: true });
  children[1].emit('message', { id: children[1].last.id, ok: true, result: { enabled: true, url: 'http://192.168.1.5:1234/token', expiresAt: new Date(Date.now() + 60000).toISOString() } });
  await share;
  win.webContents.open({ url: 'http://192.168.1.5:1234/token' });
  win.webContents.open({ url: 'http://192.168.1.5:1234/other' });
  assert.deepEqual(opened, ['http://192.168.1.5:1234/token']);
  const enable = handlers.get('session.share')(sender, { sessionId: 's', enabled: true });
  const enableId = children[1].last.id;
  const disable = handlers.get('session.share')(sender, { sessionId: 's', enabled: false });
  const disableId = children[1].last.id;
  children[1].emit('message', { id: enableId, ok: true, result: { enabled: true, url: 'http://192.168.1.5:1234/token', expiresAt: new Date(Date.now() + 60000).toISOString() } });
  children[1].emit('message', { id: disableId, ok: true, result: { enabled: false } });
  await Promise.all([enable, disable]);
  win.webContents.open({ url: 'http://192.168.1.5:1234/token' });
  assert.equal(opened.length, 1);
  children[1].emit('exit', 1); children[2].emit('exit', 1); children[3].emit('exit', 1);
  assert.equal(children.length, 4);
  win.webContents.open({ url: 'http://192.168.1.5:1234/token' });
  assert.equal(opened.length, 1);
  await assert.rejects(handlers.get('session.plan')(sender, {}), error => JSON.parse(error.message).code === 'CORE_EXITED');
  // Quitting: the window is destroyed while the core still reports session shutdown events.
  const before = events.length;
  win.destroyed = true; win.webContents.send = () => { throw new TypeError('Object has been destroyed'); };
  assert.doesNotThrow(() => children[3].emit('exit', 1));
  win.emit('closed');
  assert.equal(events.length, before);
  for (const index of [1, 2, 3]) children[index].emit('exit', 1);
  assert.equal(children.length, 4); assert.equal(events.at(-1).event, 'core.stopped', 'depois de 3 reinícios em 1 minuto a tela fica sabendo que o núcleo não volta');
  running = 2; const asked = []; const answers = [0, 1];
  dialog.showMessageBoxSync = (...args) => { asked.push(args.at(-1).message); return answers.shift(); };
  let prevented = false;
  win.emit('close', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'Cancelar mantém a janela e as sessões'); assert.deepEqual(asked, ['Há 2 sessões em andamento.']);
  prevented = false; win.emit('close', { preventDefault() { prevented = true; } });
  assert.equal(prevented, false); app.emit('before-quit', { preventDefault() { prevented = true; } });
  assert.equal(asked.length, 2, 'confirmado uma vez, sair não pergunta de novo');
});

test('doctor.install aceita os ids instaláveis e recusa Android SDK e emulador sem aceite explícito das licenças', async () => {
  const { validators } = await import('../../../../../electron/ipc/validation/ipc-schemas.mjs');
  const valid = validators['doctor.install'];
  for (const payload of [{ id: 'node', version: '22.1.0' }, { id: 'jdk', version: '21' }, { id: 'cocoapods' }, { id: 'git' }, { id: 'ios-simulator-runtime' }, { id: 'android-emulator', acceptLicenses: true }, { id: 'android-emulator', action: 'cancel' }, { id: 'jdk', action: 'cancel' }, { id: 'android-sdk', action: 'cancel' },
    { id: 'android-sdk', acceptLicenses: true, apiLevel: 36, buildTools: '36.0.0' }]) assert.equal(valid(payload), true, JSON.stringify(payload));
  for (const payload of [{ id: 'android-sdk' }, { id: 'android-emulator' }, { id: 'android-emulator', acceptLicenses: false }, { id: 'android-sdk', acceptLicenses: false }, { id: 'ruby' }, { id: 'jdk', version: '21; rm' }, { id: 'android-sdk', acceptLicenses: true, apiLevel: '36' }]) assert.equal(valid(payload), false, JSON.stringify(payload));
});

test('process.stopPortOwner exige porta e pid inteiros e files.pick só aceita arquivo, pasta e extensões simples', async () => {
  const { validators } = await import('../../../../../electron/ipc/validation/ipc-schemas.mjs');
  const stop = validators['process.stopPortOwner'];
  assert.equal(stop({ port: 4200, pid: 1234 }), true);
  for (const payload of [{ port: 4200, pid: 1.5 }, { port: 4200, pid: '1234' }, { port: 4200, pid: 1 }, { port: 0, pid: 1234 }, { port: 4200 }, { port: 4200, pid: 1234, signal: 'SIGKILL' }]) assert.equal(stop(payload), false, JSON.stringify(payload));
  const pick = validators['files.pick'];
  for (const payload of [{}, { kind: 'file' }, { kind: 'directory' }, { kind: 'file', extensions: ['apk'] }, { kind: 'file', extensions: ['ipa', 'app'] }]) assert.equal(pick(payload), true);
  for (const payload of [{ kind: 'link' }, { path: '/' }, { extensions: [] }, { extensions: ['*'] }, { extensions: ['.apk'] }]) assert.equal(pick(payload), false);
});

test('files.reveal exige um caminho; cache.estimate e cache.prune aceitam só grupos conhecidos (a limpeza, só os removíveis)', async () => {
  const { validators } = await import('../../../../../electron/ipc/validation/ipc-schemas.mjs');
  assert.equal(validators['files.reveal']({ path: '/tmp/x' }), true);
  for (const payload of [{}, { path: '' }, { path: 1 }, { path: '/tmp/x', select: true }]) assert.equal(validators['files.reveal'](payload), false, JSON.stringify(payload));
  assert.equal(validators['cache.estimate']({ groups: ['sessions', 'dependencies', 'workingCopies'] }), true);
  assert.equal(validators['cache.estimate']({ groups: ['other'] }), false);
  assert.equal(validators['cache.prune']({ groups: ['sessions', 'oldVersions', 'androidSdk', 'androidEmulator', 'sessionRecords', 'workingCopies'] }), true);
  for (const payload of [{}, { maxAgeDays: 3 }, { groups: ['configuration', 'inventado'] }, { groups: 'sessions' }, { groups: ['sessions', 'sessions'] }]) assert.equal(validators['cache.estimate'](payload), false, JSON.stringify(payload));
  for (const payload of [{}, { groups: ['configuration'] }, { groups: ['internal'] }, { includeDependencies: true }]) assert.equal(validators['cache.prune'](payload), false, JSON.stringify(payload));
});

test('install.run answers at once with the operation id: it has no long wait of its own', async () => {
  const { timeouts } = await import('../../../../../src/shared/domain/timing/ipc-timeouts.mjs');
  assert.equal(timeouts['install.run'], undefined);
});

test('update.apply answers at once and its outcome is an event: no deadline can report a finished update as an error', async () => {
  const { timeouts } = await import('../../../../../src/shared/domain/timing/ipc-timeouts.mjs');
  assert.equal(timeouts['update.apply'], undefined);
  const [core, main] = await Promise.all(['../../../../../src/entrypoints/core/machine/runner-update.mjs', '../../../../../electron/app/main.mjs'].map(file => import('node:fs/promises').then(fs => fs.readFile(new URL(file, import.meta.url), 'utf8'))));
  assert.match(core.match(/async function apply\([\s\S]*?\n {2}\}/)[0], /void updates\.applyUpdate[\s\S]*step: 'applied'[\s\S]*step: 'failed'[\s\S]*status: 'started'/);
  assert.match(main, /event === 'update\.progress' && payload\?\.step === 'applied'\) setTimeout\(relaunch/);
  assert.match(main, /const relaunch = \(\) => \{ quitConfirmed = true; reopenApp\(app\); app\.quit\(\); \}/);
  assert.doesNotMatch(main, /channel === 'update\.apply'/);
});
