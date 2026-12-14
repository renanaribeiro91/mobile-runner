import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { mkdir, writeFile, chmod, symlink } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixture } from '../helpers.mjs';
import { errorMessages } from '../../src/domain/error-messages.mjs';
import { endpointFor } from '../../src/domain/network-endpoint.mjs';
import { pinRemote } from '../../src/domain/remote-contract.mjs';
import { shareTargetPort } from '../../src/domain/share.mjs';
import { transition } from '../../src/domain/run-session.mjs';
import { stageGitSource } from '../../src/infrastructure/git-sources.mjs';
import { resolveBinary } from '../../src/infrastructure/process/resolve-binary.mjs';
import { validateStageConfiguration } from '../../src/infrastructure/config/stage.mjs';
import { startAndroidReverse } from '../../src/infrastructure/native/adb-reverse.mjs';
import { createLogger, benchmark } from '../../src/infrastructure/observation/events.mjs';
import { createLogStore } from '../../src/infrastructure/observation/log-store.mjs';
import { CdpObserver } from '../../src/infrastructure/observation/cdp.mjs';
import { startLiveSync } from '../../src/infrastructure/live-sync.mjs';
import { copySnapshot } from '../../src/infrastructure/snapshot.mjs';
import { startShareProxy } from '../../src/infrastructure/share-proxy.mjs';
import { reserveLoopbackPort } from '../../src/infrastructure/ports.mjs';
import { pointAppAtDevServer } from '../../src/infrastructure/native/live-reload.mjs';
import { startGateway } from '../../src/infrastructure/gateway/server.mjs';
import { angularOverlay } from '../../src/infrastructure/overlays/angular-config.mjs';
import { androidProfile } from '../../src/infrastructure/native/devices.mjs';
import { parseProjectContract } from '../../src/application/project-contract.mjs';
import { readSession } from '../../src/application/session.mjs';
import { readReceipt } from '../../src/infrastructure/artifacts/collect.mjs';

const localRemote = { url: 'http://localhost:4300/remoteEntry.js', version: '1.0.0', source: 'local' };

// Cada linha exerce o código real que lança o erro e confere que o usuário recebe a frase própria do código.
const cases = [
  ['ENDPOINT_AUDIENCE_INVALID', () => endpointFor({ audience: 'nuvem', port: 4200 })],
  ['PORT_INVALID', () => endpointFor({ audience: 'host-browser', port: 0 })],
  ['ENDPOINT_PATH_INVALID', () => endpointFor({ audience: 'host-browser', port: 4200, path: '/a b' })],
  ['ENDPOINT_LAN_UNAVAILABLE', () => endpointFor({ audience: 'physical-device', port: 4200, lanAddress: '8.8.8.8' })],
  ['REMOTE_PIN_REQUIRED', () => pinRemote({ url: 'nao-e-url', version: '1', source: 'local' })],
  ['REMOTE_PIN_INVALID', () => pinRemote({ url: 'https://exemplo.test/app.js', version: '1', source: 'published' })],
  ['REMOTE_VERSION_REQUIRED', () => pinRemote({ ...localRemote, version: '' })],
  ['REMOTE_IMMUTABLE_URL_REQUIRED', () => pinRemote({ url: 'https://exemplo.test/latest/remoteEntry.js', version: 'latest', source: 'published' })],
  ['SHARE_NOT_AVAILABLE', () => shareTargetPort({ platform: 'android', state: 'RUNNING', port: 4200 })],
  ['SESSION_TRANSITION_INVALID', () => transition('STOPPED', 'RUNNING')],
  ['CONFIG_SELECTION_MISMATCH', () => validateStageConfiguration({ schemaVersion: 1, host: 'a', stage: 'x', variant: 'v', values: {} }, { host: 'b', backendStage: 'x', variant: 'v' }, [])],
  ['CONFIG_INPUT_INVALID', () => validateStageConfiguration({ schemaVersion: 1, host: 'a', stage: 'x', variant: 'v', values: [] }, { host: 'a', backendStage: 'x', variant: 'v' }, [])],
  ['DEVICE_SELECTION_REQUIRED', () => startAndroidReverse({ sessionRoot: os.tmpdir(), device: '', port: 4200 })],
  ['LOG_BUDGET_INVALID', () => createLogger({ sessionRoot: os.tmpdir(), sessionId: 's', persist: false, maxBytes: 10 })],
  ['LOG_BUDGET_INVALID', () => createLogStore({ sessionRoot: os.tmpdir(), sessionId: 's', maxBytes: 0 })],
  ['LOG_BATCH_CONFIG_INVALID', () => createLogStore({ sessionRoot: os.tmpdir(), sessionId: 's', batchSize: 0 })],
  ['METRIC_INVALID', () => benchmark([10, -1, 12])],
  ['CDP_ENDPOINT_INVALID', () => new CdpObserver({ logger: {} }).attach('ws://exemplo.test:9222/devtools')],
  ['CDP_COMMAND_DENIED', () => new CdpObserver({ logger: {} }).command('Page.navigate')],
  ['CDP_BACKPRESSURE', () => new CdpObserver({ logger: {} }).command('Network.enable')],
  ['CDP_MESSAGE_TOO_LARGE', () => new CdpObserver({ logger: {} }).receive('x'.repeat(1024 ** 2 + 1))],
  ['LIVE_DEBOUNCE_INVALID', () => startLiveSync({ sourceRoot: os.tmpdir(), sessionRoot: os.tmpdir(), workspace: 'w', debounceMs: 1 })],
  ['SNAPSHOT_NAME_INVALID', () => copySnapshot({ source: os.tmpdir(), sessionRoot: os.tmpdir(), name: '../ruim', quotaBytes: 1 })],
  ['DISK_BUDGET_REQUIRED', () => copySnapshot({ source: os.tmpdir(), sessionRoot: os.tmpdir(), name: 'ok' })],
  ['SHARE_TARGET_INVALID', () => startShareProxy({ targetPort: 0, address: '192.168.0.10' })],
  ['SHARE_NO_LAN_ADDRESS', () => startShareProxy({ targetPort: 4200, address: null })],
  ['PORT_RESERVATION_FAILED', () => reserveLoopbackPort(-1)],
  ['NATIVE_SERVER_OVERRIDE_UNSAFE', () => pointAppAtDevServer({ work: os.tmpdir(), platform: 'ios', url: 'http://exemplo.test:4200/' })],
  ['GATEWAY_ORIGIN_INVALID', () => startGateway({ remote: localRemote, allowedOrigins: ['http://exemplo.test'] })],
  ['CONTRACT_DRIFT', () => angularOverlay({ projects: { app: {} } }, 'app')],
  ['COMMAND_INVALID', () => androidProfile('aparelho inválido', undefined, '/adb')],
  ['PROJECT_CONTRACT_INVALID', () => parseProjectContract('{"schemaVersion":3,"environments":{},"run":{}}')],
  ['SESSION_ID_INVALID', () => readSession(os.tmpdir(), '../fora')],
  ['ARTIFACT_RECEIPT_INVALID', () => readReceipt(os.tmpdir(), '../fora')],
];

for (const [code, run] of cases) {
  test(`${code}: o código real lança e o usuário recebe a frase própria`, async () => {
    const error = await Promise.resolve().then(run).then(() => null, (failure) => failure);
    assert.ok(error, `esperava que o código lançasse ${code}`);
    assert.equal(error.code, code);
    assert.ok(Object.hasOwn(errorMessages, code), `${code} sem frase no catálogo`);
    assert.notEqual(errorMessages[code], errorMessages.CORE_FAILURE);
  });
}

test('SESSION_NOT_FOUND: sessão que não existe na pasta de dados tem frase própria', async (t) => {
  const root = await fixture(t);
  await assert.rejects(readSession(root, '00000000-0000-4000-8000-000000000000'), { code: 'SESSION_NOT_FOUND' });
});

test('OVERLAY_ALREADY_APPLIED: não sobrescreve a configuração runner-dev que o projeto já tem', () => {
  const builder = { build: { builder: 'ngx-build-plus:browser', configurations: { 'runner-dev': {} } }, serve: { builder: 'ngx-build-plus:dev-server' } };
  assert.throws(() => angularOverlay({ projects: { app: { architect: builder } } }, 'app'), { code: 'OVERLAY_ALREADY_APPLIED' });
  assert.ok(errorMessages.OVERLAY_ALREADY_APPLIED);
});

const stageSelection = { host: 'example', backendStage: 'dsv', variant: 'standard', platform: 'web', remoteSource: 'published' };
const stageRule = (field, type = 'string') => ({ host: 'example', field, sourceName: field, type, securityScope: 'PUBLIC_BROWSER_CONFIG', stageScope: 'dsv', whenRequired: 'AT_BOOTSTRAP' });
const stageInput = (values, extra = {}) => ({ schemaVersion: 1, host: 'example', stage: 'dsv', variant: 'standard', values, ...extra });

test('configuração de ambiente recusa produção por arquivo, origem de produção e endereço com credencial', () => {
  const rules = [stageRule('production', 'boolean'), stageRule('apiUrl')];
  assert.throws(() => validateStageConfiguration(stageInput({ production: true }), stageSelection, rules), { code: 'PRD_AUTHORIZATION_REQUIRED' });
  assert.throws(() => validateStageConfiguration(stageInput({}, { networkOrigins: ['https://api.prd.exemplo.test'] }), stageSelection, rules), { code: 'NETWORK_ORIGIN_INVALID' });
  assert.throws(() => validateStageConfiguration(stageInput({ apiUrl: 'https://usuario:senha@exemplo.test/' }), stageSelection, rules), { code: 'CONFIG_URL_UNSAFE' });
  for (const code of ['PRD_AUTHORIZATION_REQUIRED', 'NETWORK_ORIGIN_INVALID', 'CONFIG_URL_UNSAFE']) assert.notEqual(errorMessages[code], errorMessages.CORE_FAILURE);
});

test('GIT_ARCHIVE_UNSAFE: uma versão com link simbólico não é copiada para a sessão', async (t) => {
  const temp = await fixture(t), repo = path.join(temp, 'repo');
  await mkdir(repo);
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
  run('init'); run('config', 'user.name', 'Fixture'); run('config', 'user.email', 'fixture@example.invalid');
  await writeFile(path.join(repo, 'a.txt'), 'a');
  await symlink('a.txt', path.join(repo, 'atalho.txt'));
  run('add', '.'); run('commit', '-m', 'fixture');
  await assert.rejects(stageGitSource({ root: repo, sha: run('rev-parse', 'HEAD'), destination: path.join(temp, 'destino') }), { code: 'GIT_ARCHIVE_UNSAFE' });
  assert.ok(errorMessages.GIT_ARCHIVE_UNSAFE);
});

test('Live Reload recusa caminho fora do projeto, link simbólico e uso depois de encerrado', async (t) => {
  const root = await fixture(t), source = path.join(root, 'source'), session = path.join(root, 'sessions/s1');
  await mkdir(source, { recursive: true }); await mkdir(path.join(session, 'workspace'), { recursive: true });
  await writeFile(path.join(source, 'real.txt'), 'real');
  await symlink('real.txt', path.join(source, 'atalho.txt'));
  // Uma recusa deixa a fila daquela instância rejeitada; cada caso usa a sua.
  const start = () => startLiveSync({ sourceRoot: source, sessionRoot: session, workspace: 'workspace', workspaceDir: 'workspace', debounceMs: 40 });
  const outside = await start();
  await assert.rejects(outside.reconcile('../fora.txt'), { code: 'LIVE_PATH_INVALID' });
  const link = await start();
  await assert.rejects(link.reconcile('atalho.txt'), { code: 'LIVE_SOURCE_SYMLINK' });
  const stopped = await start();
  await stopped.stop();
  await assert.rejects(stopped.reconcile('real.txt'), { code: 'LIVE_WATCH_STOPPED' });
  await Promise.allSettled([outside.stop(), link.stop()]);
  for (const code of ['LIVE_PATH_INVALID', 'LIVE_SOURCE_SYMLINK', 'LIVE_WATCH_STOPPED']) assert.notEqual(errorMessages[code], errorMessages.CORE_FAILURE);
});

async function androidSdkWithAdb(t, script) {
  const sessionRoot = await fixture(t);
  const adb = path.join(sessionRoot, 'workspaces/android-sdk/platform-tools/adb');
  await mkdir(path.dirname(adb), { recursive: true });
  await writeFile(adb, `#!/bin/sh\n${script}\n`);
  await chmod(adb, 0o755);
  return sessionRoot;
}
const adbDevices = "if [ \"$1\" = devices ]; then printf 'List of devices attached\\n%s\\tdevice\\n' \"${DEVICE:-emulator-5554}\"; exit 0; fi";

test('adb reverse: aparelho ausente, porta já encaminhada e falha do cabo viram erros com frase', async (t) => {
  const absent = await androidSdkWithAdb(t, "printf 'List of devices attached\\n'; exit 0");
  await assert.rejects(startAndroidReverse({ sessionRoot: absent, device: 'emulator-5554', port: 4200 }), { code: 'DEVICE_NOT_READY' });
  const busy = await androidSdkWithAdb(t, `${adbDevices}\nprintf 'emulator-5554 tcp:4200 tcp:4200\\n'`);
  await assert.rejects(startAndroidReverse({ sessionRoot: busy, device: 'emulator-5554', port: 4200 }), { code: 'DEVICE_REVERSE_CONFLICT' });
  const broken = await androidSdkWithAdb(t, `${adbDevices}\nexit 1`);
  await assert.rejects(startAndroidReverse({ sessionRoot: broken, device: 'emulator-5554', port: 4200 }), { code: 'DEVICE_TRANSPORT_UNAVAILABLE' });
  for (const code of ['DEVICE_NOT_READY', 'DEVICE_REVERSE_CONFLICT', 'DEVICE_TRANSPORT_UNAVAILABLE']) assert.notEqual(errorMessages[code], errorMessages.CORE_FAILURE);
});
