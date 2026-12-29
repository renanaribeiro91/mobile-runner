import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

test('sair de novo enquanto as sessões param espera a parada, em vez de fechar no meio dela', async () => {
  let stopped;
  let leaving = false;
  let quits = 0;
  const app = Object.assign(new EventEmitter(), { isPackaged: true, setPath() {}, requestSingleInstanceLock: () => true, whenReady: () => new Promise(() => {}), quit: () => { quits += 1; }, exit() {} });
  const core = { leaving: () => leaving, shutdown: () => { leaving = true; return new Promise(resolve => { stopped = resolve; }); }, request() {} };
  const source = readFileSync(new URL('../../../../electron/app/main.mjs', import.meta.url), 'utf8')
    .replace(/^import .*;\n/gm, '').replace('import.meta.url', "'file:///fake/electron/app/main.mjs'");
  const nothing = () => ({});
  const constants = { ...await import('../../../../electron/app/main.constants.mjs'), PROBE_PARTITION: 'mr-app-probe', ...await import('../../../../src/shared/domain/devices/android-terms.constants.mjs') };
  vm.runInNewContext(source, { ...constants, app, path, fileURLToPath, URL, process, console, setTimeout,
    dataDir: '/fake/data', userDataDir: '/fake/data', prepareDataFolder: dir => ({ electronData: `${dir}/electron`, sessionData: `${dir}/electron/sessions` }), createAppReadyCheck: () => ({ note() {}, clear() {} }),
    createStrayErrorLog: () => () => {}, onStrayError() {}, protocol: { registerSchemesAsPrivileged() {} }, ipcMain: { handle() {} }, channels: [],
    BrowserWindow: { getAllWindows: () => [] }, prerequisiteCatalog: [], startedByRunner: () => false, agentInstallUrls: {}, accessUrls: {}, VERSION_GUIDES: {}, runtimeOptions: nothing,
    powerSaveBlocker: {}, safeStorage: {}, session: {}, shell: {}, systemPreferences: {}, utilityProcess: {}, dialog: {}, screen: {}, timeouts: {}, createWakeLock: () => ({ count: () => 0 }), createActiveShares: nothing, createWebRecorder: () => ({ stopAll: async () => {} }),
    createCoreProcess: () => core, createWebSessions: nothing, createAgentServices: nothing, createPageGuard: nothing,
    createSecretStore: nothing, createWindowCalls: nothing, createCoreCalls: nothing });
  const quit = () => { let prevented = false; app.emit('before-quit', { preventDefault() { prevented = true; } }); return prevented; };
  assert.equal(quit(), true, 'o primeiro pedido espera a parada');
  assert.equal(quit(), true, 'o segundo também');
  stopped();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(quits, 1);
  assert.equal(quit(), false, 'parado tudo, o app sai');
});
