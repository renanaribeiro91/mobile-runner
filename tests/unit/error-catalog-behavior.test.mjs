import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixture } from '../helpers.mjs';
import { errorMessages } from '../../src/shared/domain/error-messages.mjs';
import { endpointFor } from '../../src/shared/domain/network-endpoint.mjs';
import { shareTargetPort } from '../../src/contexts/device-route/domain/share.mjs';
import { transition } from '../../src/contexts/sessions/domain/run-session.mjs';
import { stageGitSource } from '../../src/contexts/source/infrastructure/git-sources.mjs';
import { resolveBinary } from '../../src/shared/process/resolve-binary.mjs';
import { createLogStore } from '../../src/contexts/observation/infrastructure/logs/log-store.mjs';
import { startLiveSync } from '../../src/contexts/source/infrastructure/live-sync.mjs';
import { copySnapshot } from '../../src/contexts/source/infrastructure/snapshot.mjs';
import { startShareProxy } from '../../src/contexts/device-route/infrastructure/share-proxy.mjs';
import { reserveLoopbackPort } from '../../src/shared/process/ports.mjs';
import { pointAppAtDevServer } from '../../src/contexts/source/infrastructure/live-reload.mjs';
import { androidProfile } from '../../src/contexts/devices/infrastructure/android/android-app.mjs';
import { parseProjectContract } from '../../src/contexts/projects/application/project-contract.mjs';
import { readSession } from '../../src/contexts/sessions/application/session.mjs';
import { readReceipt } from '../../src/contexts/build/infrastructure/artifacts/collect.mjs';

// Cada linha exerce o código real que lança o erro e confere que o usuário recebe a frase própria do código.
const cases = [
  ['ENDPOINT_AUDIENCE_INVALID', () => endpointFor({ audience: 'nuvem', port: 4200 })],
  ['PORT_INVALID', () => endpointFor({ audience: 'host-browser', port: 0 })],
  ['ENDPOINT_PATH_INVALID', () => endpointFor({ audience: 'host-browser', port: 4200, path: '/a b' })],
  ['ENDPOINT_LAN_UNAVAILABLE', () => endpointFor({ audience: 'physical-device', port: 4200, lanAddress: '8.8.8.8' })],
  ['SHARE_NOT_AVAILABLE', () => shareTargetPort({ platform: 'android', state: 'RUNNING', port: 4200 })],
  ['SESSION_TRANSITION_INVALID', () => transition('STOPPED', 'RUNNING')],
  ['LOG_BUDGET_INVALID', () => createLogStore({ sessionRoot: os.tmpdir(), sessionId: 's', maxBytes: 0 })],
  ['LOG_BATCH_CONFIG_INVALID', () => createLogStore({ sessionRoot: os.tmpdir(), sessionId: 's', batchSize: 0 })],
  ['LIVE_DEBOUNCE_INVALID', () => startLiveSync({ sourceRoot: os.tmpdir(), sessionRoot: os.tmpdir(), workspace: 'w', debounceMs: 1 })],
  ['SNAPSHOT_NAME_INVALID', () => copySnapshot({ source: os.tmpdir(), sessionRoot: os.tmpdir(), name: '../ruim', quotaBytes: 1 })],
  ['DISK_BUDGET_REQUIRED', () => copySnapshot({ source: os.tmpdir(), sessionRoot: os.tmpdir(), name: 'ok' })],
  ['SHARE_TARGET_INVALID', () => startShareProxy({ targetPort: 0, address: '192.168.0.10' })],
  ['SHARE_NO_LAN_ADDRESS', () => startShareProxy({ targetPort: 4200, address: null })],
  ['PORT_RESERVATION_FAILED', () => reserveLoopbackPort(-1)],
  ['NATIVE_SERVER_OVERRIDE_UNSAFE', () => pointAppAtDevServer({ work: os.tmpdir(), platform: 'ios', url: 'http://exemplo.test:4200/' })],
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
