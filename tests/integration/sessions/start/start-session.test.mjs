import test from 'node:test';
import { caFile } from '../../../../src/contexts/toolchain/infrastructure/environment/certificates/corporate-ca.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import { fixture } from '../../../support/core/helpers.mjs';
import { createSessionCoordinator } from '../../../../src/contexts/sessions/application/start/start-session.mjs';
import { computeSessionPlanDigest } from '../../../../src/contexts/sessions/domain/plan/plan-digest.mjs';
import { failureMessage } from '../../../../src/contexts/sessions/domain/end/failure-message.mjs';
import { STOPPED_BY_YOU } from '../../../../src/contexts/sessions/domain/end/stop-reason.constants.mjs';
import { chooseDeviceHost } from '../../../../src/contexts/device-route/infrastructure/host/device-host.mjs';
import { IOS_REVERSE } from '../../../../src/contexts/device-route/infrastructure/host/device-host.constants.mjs';
import { isPackagedPhone } from '../../../../src/contexts/installs/infrastructure/packaged-phones.mjs';
import { RunnerError } from '../../../../src/shared/domain/errors/errors.mjs';
import { createSession, listSessions, readSession } from '../../../../src/contexts/sessions/application/store/session-store.mjs';
import { stopSession, cleanupSession } from '../../../../src/contexts/sessions/application/stop/session-stop.mjs';
import { withLinkUsers, checkedAlsoStop } from '../../../../src/contexts/sessions/application/links/session-links.mjs';
import { resolveBinary } from '../../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { dependencyKey } from '../../../../src/contexts/source/infrastructure/dependencies/key/dependency-key.mjs';
import { addRepository } from '../../../../src/contexts/projects/application/registration/register-project.mjs';
import { loadRepositoryManifest } from '../../../../src/contexts/projects/infrastructure/contracts/config-contracts.mjs';
import { stageGitSource } from '../../../../src/contexts/source/infrastructure/git/sources/git-stage.mjs';
import { setSettings } from '../../../../src/contexts/settings/infrastructure/preferences/settings.mjs';
import { acquireRunnerLock } from '../../../../src/shared/files/locks/runner-lock.mjs';
import { killTree } from '../../../../src/shared/process/termination/kill-tree.mjs';
import { sessionLogStore } from '../../../../src/contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { liveReloadOf } from '../../../../src/contexts/source/domain/live-reload/live-reload.mjs';
import { artifactDigest } from '../../../../src/contexts/build/infrastructure/artifacts/artifact-identity.mjs';
import { startShareProxy } from '../../../../src/contexts/device-route/infrastructure/sharing/proxy/share-proxy.mjs';

const REGISTRY = 'https://registry.example.invalid/';
const NODE = '20.11.1';
const SECRET = 'SENTINEL-CONFIG-SECRET-123456789';
// The project is registered from a real fixture repository by inspection; its id and intent are set per setup.
let ID, intent;
const hash = text => createHash('sha256').update(text).digest('hex');

async function setup(t, { contract = {}, files = {}, ...overrides } = {}) {
  const root = await fixture(t);
  const checkout = path.join(root, 'checkout');
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const callGit = (...args) => execFileSync(git, ['-C', checkout, ...args], {
    encoding: 'utf8', timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }).trim();
  callGit('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.2.3', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, 'package-lock.json'), JSON.stringify({ name: 'example-app', lockfileVersion: 3 }));
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } }, prd: { web: { scripts: ['start'] } } }, ...contract }));
  await writeFile(path.join(checkout, '.nvmrc'), NODE);
  for (const [name, text] of Object.entries(files)) { await mkdir(path.dirname(path.join(checkout, name)), { recursive: true }); await writeFile(path.join(checkout, name), text); }
  callGit('add', '--', '.');
  callGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'snapshot');
  callGit('branch', '-M', 'main');
  const commitSha = callGit('rev-parse', 'HEAD');
  ID = (await addRepository(checkout, root)).id;
  intent = Object.freeze({ repositoryId: ID, stage: 'dsv', platform: 'web', variant: '', sourceMode: 'ref', ref: 'main' });
  const manifest = await loadRepositoryManifest(ID, root);
  const key = (await dependencyKey(checkout, NODE, REGISTRY)).key;
  const configDigest = hash('validated-materialization-fixture');
  const planDigest = computeSessionPlanDigest(intent, { commitSha, dependencyKey: key, configDigest });
  const plan = () => ({ status: 'READY', planDigest,
    evidence: { commitSha, dependencyKey: key, configDigest },
    items: [{ id: 'workspace', status: 'ok' }, { id: 'config', status: 'ok' }] });
  const stats = { staged: [], started: [], stopped: [], released: 0, finished: new Map(), plans: 0 };
  let nextPort = 4201;
  const dependencies = {
    root,
    // The emulator's DNS is the machine's UDP port 53: a test never opens the real one (a session that outlived its test would keep the run from ending).
    startDns: async () => ({ stop: async () => {} }),
    // No app asks for its first screen here: the real minute would only be waited out.
    firstScreenMs: 50,
    planner: async () => { stats.plans++; return plan(); },
    runtimeResolver: async workspace => {
      assert.equal(await readFile(path.join(workspace, '.nvmrc'), 'utf8'), NODE);
      return { version: NODE, nodePath: '/fixture/node', npmCliPath: '/fixture/npm-cli.js' };
    },
    npmrcReader: async () => ({}), registryResolver: () => REGISTRY,
    installDependencies: async (workspace, node, registry, options) => {
      assert.equal(options.mode, 'web');
      assert.equal(options.root, root);
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(node.version, NODE);
      assert.equal(registry, REGISTRY);
      return { key: (await dependencyKey(workspace, node.version, registry)).key };
    },
    materializer: async ({ workspace, signal }) => {
      signal.throwIfAborted();
      assert.ok(workspace.startsWith(path.join(root, 'sessions')));
      return { configDigest, env: { GOOGLE_MAPS_KEY: SECRET } };
    },
    stageSource: async args => { stats.staged.push(args); return stageGitSource(args); },
    reservePort: async preferred => {
      assert.equal(preferred, manifest.devServer.port);
      const port = nextPort++;
      let released = false;
      return { port, host: '127.0.0.1', release: async () => {
        if (!released) { released = true; stats.released++; }
      } };
    },
    adapter: async ({ workspace, sessionRoot, port, portReservation, env, signal }) => {
      signal.throwIfAborted();
      assert.ok(workspace.startsWith(sessionRoot + path.sep));
      assert.equal(env.GOOGLE_MAPS_KEY, SECRET);
      await portReservation.release();
      let complete;
      const completed = new Promise(resolve => { complete = resolve; });
      const info = { workspace, port };
      stats.started.push(info);
      stats.finished.set(port, complete);
      let stopped = false;
      return { port, serverUrl: `http://127.0.0.1:${port}`,
        remoteUrl: `http://127.0.0.1:${port}/1.2.3/remoteEntry.js`,
        readiness: 'REMOTE_HTTP_READY', appReady: 'UNVERIFIED', completed,
        stop: async () => {
          if (!stopped) { stopped = true; stats.stopped.push(port); complete({ status: 'STOPPED' }); }
          return completed;
        } };
    },
    ...overrides,
  };
  return { root, checkout, commitSha, planDigest, plan, stats, dependencies,
    coordinator: createSessionCoordinator(dependencies) };
}

async function absent(file) {
  await assert.rejects(access(file), { code: 'ENOENT' });
}

test('Start usa credencial e as autoridades do computador sem gravar o token no estado', async t => {
  const context = await setup(t);
  const token = 'REGISTRY-SECRET-SENTINEL';
  await setSettings({ allowRegistryTlsRelaxation: false }, context.root);
  // The authorities are the computer's own: the install gets the same bundle the Runner reads from the system (none when it has none).
  const trusted = await caFile(context.root);
  const coordinator = createSessionCoordinator({ ...context.dependencies, env: { MR_SECRET_REGISTRY_DEFAULT_TOKEN: token },
    secretBridge: { get: async () => { throw new Error('the token from the environment must take precedence'); } },
    installDependencies: async (workspace, node, registry, options) => {
      assert.equal(options.token, token);
      assert.equal(options.corporateCaFile ?? null, trusted);
      assert.equal(options.allowRegistryTlsRelaxation, false);
      return { key: (await dependencyKey(workspace, node.version, registry)).key };
    } });
  const started = await coordinator.start(intent, { planDigest: context.planDigest });
  assert(!await readFile(path.join(context.root, 'sessions', started.id, 'state.json'), 'utf8').then(text => text.includes(token)));
  await coordinator.stop(started.id);
});

test('Start usa token do armazenamento seguro antes da credencial npmrc', async t => {
  const context = await setup(t);
  let requested = false;
  const coordinator = createSessionCoordinator({ ...context.dependencies, env: {},
    npmrcReader: async () => ({ '//registry.example.invalid/:_authToken': 'NPMRC-SENTINEL' }),
    secretBridge: { get: async (scope, key) => {
      assert.equal(scope, 'registry/default'); assert.equal(key, 'TOKEN'); requested = true;
      return 'SECURE-SENTINEL';
    } },
    installDependencies: async (workspace, node, registry, options) => {
      assert.equal(options.token, 'SECURE-SENTINEL');
      return { key: (await dependencyKey(workspace, node.version, registry)).key };
    } });
  const started = await coordinator.start(intent, { planDigest: context.planDigest });
  assert(requested);
  await coordinator.stop(started.id);
});

test('Start instala sozinho o Node que o projeto declara e não está instalado, e registra no log', async t => {
  const context = await setup(t);
  let installed = false;
  const installs = [];
  const coordinator = createSessionCoordinator({ ...context.dependencies,
    runtimeResolver: async (workspace, manifest, options) => {
      if (!installed) throw new RunnerError('NODE_RUNTIME_MISSING', { version: NODE });
      return context.dependencies.runtimeResolver(workspace, manifest, options);
    },
    nodeInstaller: async (version, options) => { installs.push(version); assert.ok(options.signal instanceof AbortSignal); installed = true; } });
  const started = await coordinator.start(intent, { planDigest: context.planDigest });
  assert.deepEqual(installs, [NODE]);
  const events = await readFile(path.join(context.root, 'sessions', started.id, 'events.jsonl'), 'utf8');
  assert.match(events, /PHASE_NODE_INSTALL/);
  await coordinator.stop(started.id);
});

test('sessões V5 são listadas com legadas e encerram pelo controle do proprietário', async t => {
  const { root, coordinator, planDigest } = await setup(t);
  const legacy = await createSession(root);
  const started = await coordinator.start(intent, { planDigest });
  const listed = await listSessions(root);
  assert.deepEqual(new Set(listed.map(item => item.id)), new Set([legacy.state.id, started.id]));
  assert.equal((await readSession(root, started.id)).state.stage, intent.stage);
  assert.equal((await stopSession(root, started.id)).state, 'STOPPED');
  await assert.rejects(cleanupSession(root, started.id), { code: 'SESSION_OWNER_NOT_ATTACHED' });
  await coordinator.stop(started.id);
  assert.equal((await stopSession(root, started.id)).state, 'STOPPED');
});

test('CLI encerra sessão v3 em outro processo enquanto o proprietário mantém o lock', async t => {
  const { root, coordinator, planDigest, stats } = await setup(t);
  const started = await coordinator.start(intent, { planDigest });
  const lease = await acquireRunnerLock(root);
  t.after(() => lease.release());
  const cli = new URL('../../../../src/cli.mjs', import.meta.url).pathname;
  const { stdout } = await promisify(execFile)(process.execPath, [cli, 'session', 'stop', '--session', started.id, '--json'], {
    env: { ...process.env, MR_DATA_DIR: root }, timeout: 30000,
  });
  assert.equal(JSON.parse(stdout).state, 'STOPPED');
  assert.equal((await readSession(root, started.id)).state.state, 'STOPPED');
  assert.equal(stats.stopped.length, 1);
  await absent(path.join(root, 'sessions', started.id, 'control.json'));
});

test('sessão v3 grava journal sequencial e a identidade informada pelo guardian', async t => {
  const { root, dependencies, planDigest } = await setup(t);
  const coordinator = createSessionCoordinator({ ...dependencies,
    adapter: async options => {
      await options.onStarted({ pid: process.pid, guardianPid: process.pid });
      return dependencies.adapter(options);
    },
  });
  const started = await coordinator.start(intent, { planDigest });
  const sessionRoot = path.join(root, 'sessions', started.id);
  const running = (await readSession(root, started.id)).state;
  assert.equal(running.schemaVersion, 3);
  assert.equal(running.processOwner.pid, process.pid);
  assert(running.processOwner.startedAt);
  for (let sequence = 1; sequence <= running.sequence; sequence++) {
    const receipt = JSON.parse(await readFile(path.join(sessionRoot, 'receipts', `state-${String(sequence).padStart(8, '0')}.json`), 'utf8'));
    assert.equal(receipt.sequence, sequence);
  }
  await coordinator.stop(started.id);
  const stopped = (await readSession(root, started.id)).state;
  assert.equal(stopped.state, 'STOPPED');
  assert(stopped.sequence > running.sequence);
  const finalReceipt = JSON.parse(await readFile(path.join(sessionRoot, 'receipts', `state-${String(stopped.sequence).padStart(8, '0')}.json`), 'utf8'));
  assert.deepEqual(finalReceipt, stopped);
});

test('estado V5 sem propriedade válida não é aceito', async t => {
  const { root, coordinator, planDigest } = await setup(t);
  const started = await coordinator.start(intent, { planDigest });
  await coordinator.stop(started.id);
  const file = path.join(root, 'sessions', started.id, 'state.json');
  const state = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, JSON.stringify({ ...state, owner: 'other' }));
  await assert.rejects(readSession(root, started.id), { code: 'SESSION_OWNERSHIP_INVALID' });
});

test('plano bloqueado por um item com código próprio rejeita Start com o código desse item, não com o genérico', async t => {
  const context = await setup(t);
  const coordinator = createSessionCoordinator({ ...context.dependencies,
    planner: async () => ({ status: 'BLOCKED', planDigest: null, items: [{ id: 'config', status: 'ok' }, { id: 'disk', status: 'blocked', code: 'DISK_BUDGET_INSUFFICIENT' }] }) });
  await assert.rejects(coordinator.start(intent, { planDigest: context.planDigest, id: 'disk-blocked' }),
    error => error.code === 'DISK_BUDGET_INSUFFICIENT' && error.details?.item === 'disk');
});

test('plano INCOMPLETE/BLOCKED e digest incorreto rejeitam Start antes do staging', async t => {
  const context = await setup(t);
  for (const status of ['INCOMPLETE', 'BLOCKED']) {
    const coordinator = createSessionCoordinator({ ...context.dependencies,
      planner: async () => ({ status, planDigest: null, items: [{ status: 'pending' }] }) });
    await assert.rejects(coordinator.start(intent, { planDigest: context.planDigest, id: `not-ready-${status}` }),
      { code: 'PREFLIGHT_NOT_READY' });
  }
  await assert.rejects(context.coordinator.start(intent, { planDigest: hash('stale'), id: 'stale' }),
    { code: 'PREFLIGHT_STALE' });
  await absent(path.join(context.root, 'sessions', 'stale'));
  assert.equal(context.stats.staged.length, 0);
  assert.equal(context.stats.started.length, 0);
});

test('ref movido após o plano bloqueia Start antes do snapshot', async t => {
  const { root, checkout, planDigest, stats, coordinator } = await setup(t);
  const git = await resolveBinary('git');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'example-app', version: '1.2.4' }));
  execFileSync(git, ['-C', checkout, 'add', 'package.json']);
  execFileSync(git, ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'move ref']);
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'moved-ref' }), { code: 'PREFLIGHT_STALE' });
  assert.equal(stats.staged.length, 0);
  await absent(path.join(root, 'sessions/moved-ref/workspace'));
  // Falhou antes de preparar o código: o registro já diz como foi iniciada (uma branch não vira "Desenvolver").
  const failed = await stateOf(root, 'moved-ref');
  assert.deepEqual([failed.state, failed.sourceMode, failed.ref], ['FAILED', 'ref', 'main']);
});

test('cancelamento durante o preflight não cria sessão nem inicia processo', async t => {
  const context = await setup(t);
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  const coordinator = createSessionCoordinator({ ...context.dependencies,
    planner: async () => { await gate; return context.plan(); } });
  const controller = new AbortController();
  const start = coordinator.start(intent, { planDigest: context.planDigest, id: 'cancel-plan', signal: controller.signal });
  controller.abort();
  resume();
  await assert.rejects(start, { name: 'AbortError' });
  await absent(path.join(context.root, 'sessions', 'cancel-plan'));
  assert.equal(context.stats.started.length, 0);
});

test('snapshot SHA isolado, duas verificações READY, estado RUNNING e stop com limpeza', async t => {
  const { root, checkout, commitSha, planDigest, stats, coordinator } = await setup(t);
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name: 'alterado-untracked', version: '9.9.9' }));
  // A preflight fingerprint of a dirty checkout cannot change the pinned SHA.
  const started = await coordinator.start(intent, { planDigest, id: 'mfe-one' });
  assert.equal(started.state, 'RUNNING');
  assert.equal(started.readiness, 'REMOTE_HTTP_READY');
  assert.equal(started.appReady, 'UNVERIFIED');
  assert.equal(started.commitSha, commitSha);
  assert.equal(started.appVersion, '1.2.3', 'a versão é a do commit que rodou, não a do arquivo alterado');
  assert.deepEqual(started.commit, { branch: 'main', author: 'Fixture', message: 'snapshot' });
  assert.equal(stats.plans, 1, 'o Start confere o plano uma vez; a conferência depois das variáveis sai do que ele mesmo leu');
  assert.equal(stats.staged[0].sha, commitSha);
  assert.equal(stats.staged[0].excludes, undefined, 'a sessão recebe a versão inteira do projeto');
  assert.equal((JSON.parse(await readFile(path.join(stats.started[0].workspace, 'package.json')))).name, 'example-app');
  const statePath = path.join(root, 'sessions', 'mfe-one', 'state.json');
  const persisted = await readFile(statePath, 'utf8');
  assert.doesNotMatch(persisted, /SENTINEL|GOOGLE_MAPS_KEY/);
  assert.equal(JSON.parse(persisted).appReady, 'UNVERIFIED');
  const stopped = await started.stop();
  assert.equal(stopped.state, 'STOPPED');
  assert.equal(JSON.parse(await readFile(statePath, 'utf8')).state, 'STOPPED');
  await absent(stats.started[0].workspace);
  assert.deepEqual(stats.stopped, [started.port]);
  assert.equal(stats.released, 1);
  assert.equal((await readFile(path.join(checkout, 'package.json'), 'utf8')).includes('alterado-untracked'), true);
});

test('uma gravação do estado que falha não impede as seguintes: a sessão ainda para e fica registrada como parada', async t => {
  const { root, planDigest, coordinator, stats } = await setup(t);
  const started = await coordinator.start(intent, { planDigest, id: 'escrita-falhou' });
  const next = String(coordinator.get('escrita-falhou').sequence + 1).padStart(8, '0');
  await writeFile(path.join(root, 'sessions/escrita-falhou/receipts', `state-${next}.json`), 'ocupado');
  const stopped = await coordinator.stop(started.id);
  assert.equal(stopped.state, 'STOPPED');
  assert.deepEqual(stats.stopped, [started.port]);
  assert.equal(JSON.parse(await readFile(path.join(root, 'sessions/escrita-falhou/state.json'), 'utf8')).state, 'STOPPED');
});

test('duas sessões: parar uma mantém a outra executando', async t => {
  const { stats, coordinator, planDigest } = await setup(t);
  const [first, second] = await Promise.all([
    coordinator.start(intent, { planDigest, id: 'one' }),
    coordinator.start(intent, { planDigest, id: 'two' }),
  ]);
  await coordinator.stop(first.id);
  assert.equal(coordinator.get(first.id).state, 'STOPPED');
  assert.equal(coordinator.get(second.id).state, 'RUNNING');
  assert.deepEqual(stats.stopped, [first.port]);
  await coordinator.stop(second.id);
  assert.equal(coordinator.get(second.id).state, 'STOPPED');
  assert.equal(stats.released, 2);
});

test('servidor do projeto que falha sem causa própria leva como causa o erro que a ferramenta escreveu nesta etapa', async t => {
  const context = await setup(t, { adapter: async ({ sessionRoot }) => {
    const store = sessionLogStore({ sessionRoot, sessionId: path.basename(sessionRoot) });
    await store.append({ channel: 'build', severity: 'error', code: 'MFE_BUILD_DIAGNOSTIC', source: 'Servidor do projeto', lines: ["✘ [ERROR] TS2304: Cannot find name 'conta'.", '', 'src/app/app.ts:3:1'], ts: new Date().toISOString() });
    await store.close();
    throw new RunnerError('MFE_BUILD_FAILED');
  } });
  await assert.rejects(context.coordinator.start(intent, { planDigest: context.planDigest, id: 'build-failed' }), { code: 'MFE_BUILD_FAILED' });
  assert.equal(context.coordinator.get('build-failed').reasonDetail, "✘ [ERROR] TS2304: Cannot find name 'conta'.");
});

test('falha da instalação deixa no log as linhas do instalador e a causa no motivo da sessão', async t => {
  const output = ['code ERESOLVE', 'ERESOLVE could not resolve', '', 'Could not resolve dependency:', 'peer lib-a@"^1.0.0" from lib-b@2.0.0'];
  const context = await setup(t, { installDependencies: async () => {
    throw new RunnerError('DEPENDENCY_INSTALL_FAILED', { source: 'Instalação das dependências', output, cause: 'ERESOLVE could not resolve' });
  } });
  await assert.rejects(context.coordinator.start(intent, { planDigest: context.planDigest, id: 'install-failed' }), { code: 'DEPENDENCY_INSTALL_FAILED' });
  const session = context.coordinator.get('install-failed');
  assert.equal(session.reason, 'DEPENDENCY_INSTALL_FAILED'); assert.equal(session.reasonDetail, 'ERESOLVE could not resolve');
  const events = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'install-failed'), sessionId: 'install-failed', reader: true }).query({});
  assert.deepEqual(events.find(event => event.channel === 'build' && event.severity === 'error')?.lines, output);
  assert.ok(events.some(event => event.channel === 'runner' && event.severity === 'error' && event.message?.endsWith('Causa: ERESOLVE could not resolve')));
});

test('mudança da chave interrompe antes do spawn e limpa workspace', async t => {
  const context = await setup(t, { installDependencies: async () => ({ key: hash('unexpected') }) });
  await assert.rejects(context.coordinator.start(intent, { planDigest: context.planDigest, id: 'key-changed' }),
    { code: 'PREFLIGHT_STALE' });
  assert.equal(context.stats.started.length, 0);
  assert.equal(context.coordinator.get('key-changed').state, 'FAILED');
  await absent(path.join(context.root, 'sessions/key-changed/workspace'));
});

test('stop durante o staging cancela Start sem iniciar processo', async t => {
  let signalStage;
  const inStage = new Promise(resolve => { signalStage = resolve; });
  let releaseStage;
  const stageGate = new Promise(resolve => { releaseStage = resolve; });
  const { coordinator, stats, planDigest, root } = await setup(t, { stageSource: async args => {
    signalStage();
    await stageGate;
    return stageGitSource(args);
  } });
  const start = coordinator.start(intent, { planDigest, id: 'cancel-stage' });
  await inStage;
  const stop = coordinator.stop('cancel-stage');
  releaseStage();
  await assert.rejects(start);
  assert.equal((await stop).state, 'STOPPED');
  assert.equal(stats.started.length, 0);
  await absent(path.join(root, 'sessions/cancel-stage/workspace'));
});

test('saída inesperada do processo reprova sessão e limpa workspace', async t => {
  const { coordinator, stats, planDigest, root } = await setup(t);
  const result = await coordinator.start(intent, { planDigest, id: 'exited' });
  stats.finished.get(result.port)({ status: 'EXITED', code: 0 });
  // FAILED is persisted before the async cleanup; observe both outcomes.
  let cleaned = false;
  for (let n = 0; n < 100; n++) {
    const workspace = path.join(root, 'sessions/exited/workspace');
    cleaned = await access(workspace).then(() => false, error => error.code === 'ENOENT');
    if (coordinator.get('exited').state === 'FAILED' && cleaned) break;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(coordinator.get('exited').state, 'FAILED');
  assert.equal(cleaned, true);
});

test('saída inesperada só publica FAILED após liberar workspace; Stop espera cleanup', async t => {
  const { dependencies, planDigest, stats, root } = await setup(t);
  let releaseCleanup;
  const cleanupGate = new Promise(resolve => { releaseCleanup = resolve; });
  t.after(() => releaseCleanup());
  let cleanupStarted;
  const enteredCleanup = new Promise(resolve => { cleanupStarted = resolve; });
  const coordinator = createSessionCoordinator({ ...dependencies,
    reservePort: async preferred => {
      const reservation = await dependencies.reservePort(preferred);
      let releases = 0;
      return { ...reservation, release: async () => {
        if (++releases === 2) { cleanupStarted(); await cleanupGate; }
        return reservation.release();
      } };
    },
  });
  const started = await coordinator.start(intent, { planDigest, id: 'exit-cleanup-race' });
  stats.finished.get(started.port)({ status: 'EXITED', code: 0 });
  await enteredCleanup;
  assert.equal(JSON.parse(await readFile(path.join(root, 'sessions', started.id, 'state.json'), 'utf8')).state, 'RUNNING');
  let stopped = false;
  const stop = coordinator.stop(started.id).then(state => { stopped = true; return state; });
  try {
    assert.equal(stopped, false);
    assert.equal(coordinator.get(started.id).state, 'RUNNING');
  } finally { releaseCleanup(); }
  assert.equal((await stop).state, 'FAILED');
  assert.equal(stopped, true);
  await absent(path.join(root, 'sessions/exit-cleanup-race/workspace'));
});

test('falha na limpeza do processo preserva workspace para recuperação', async t => {
  const { coordinator, stats, planDigest, root } = await setup(t);
  const result = await coordinator.start(intent, { planDigest, id: 'cleanup-failed' });
  stats.finished.get(result.port)({ status: 'FAILED', cleanupFailed: true });
  for (let n = 0; n < 100 && coordinator.get(result.id).state !== 'FAILED'; n++) {
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.equal(coordinator.get(result.id).reason, 'PROCESS_STOP_FAILED');
  await access(path.join(root, 'sessions/cleanup-failed/workspace'));
  await assert.rejects(coordinator.stop(result.id), { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get(result.id).state, 'STOP_FAILED');
  await access(path.join(root, 'sessions/cleanup-failed/workspace'));
});

for (const [name, finish] of [['parar de novo', (coordinator, id) => coordinator.stop(id)], ['verificar', (coordinator, id) => coordinator.verify(id)]]) {
  test(`parada que falhou fica em STOP_FAILED e ${name} conclui STOPPED depois que os processos morreram`, { skip: process.platform === 'win32' }, async t => {
    const context = await setup(t);
    const spawnOwner = async () => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', shell: false });
      await once(child, 'spawn');
      t.after(() => killTree(child.pid).catch(() => {}));
      return child;
    };
    const [leader, guardian] = [await spawnOwner(), await spawnOwner()];
    const coordinator = createSessionCoordinator({ ...context.dependencies, adapter: async options => {
      const server = await context.dependencies.adapter(options);
      await options.onStarted({ pid: leader.pid, guardianPid: guardian.pid });
      return { ...server, stop: async () => ({ status: 'FAILED' }) };
    } });
    const result = await coordinator.start(intent, { planDigest: context.planDigest, id: 'stop-failed-then-dead' });
    await assert.rejects(coordinator.stop(result.id), { code: 'PROCESS_STOP_FAILED' });
    assert.equal(coordinator.get(result.id).state, 'STOP_FAILED');
    assert.equal((await coordinator.verify(result.id)).state, 'STOP_FAILED');
    await access(path.join(context.root, 'sessions/stop-failed-then-dead/workspace'));
    const closed = Promise.all([once(leader, 'close'), once(guardian, 'close')]);
    await Promise.all([killTree(leader.pid), killTree(guardian.pid)]);
    await closed;
    assert.equal((await finish(coordinator, result.id)).state, 'STOPPED');
    assert.equal(coordinator.get(result.id).state, 'STOPPED');
    assert.equal(coordinator.get(result.id).reason, undefined);
    await absent(path.join(context.root, 'sessions/stop-failed-then-dead/workspace'));
  });
}

test('adapter que falha logo depois de lançar: verificar acha o processo vivo e parar encerra o grupo', { skip: process.platform === 'win32' }, async t => {
  const context = await setup(t);
  const spawned = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore', shell: false });
  await once(spawned, 'spawn');
  t.after(() => killTree(spawned.pid).catch(() => {}));
  const coordinator = createSessionCoordinator({ ...context.dependencies, adapter: async options => {
    await options.onSpawned({ guardianPid: spawned.pid });
    throw Object.assign(new Error(), { code: 'PROCESS_STOP_FAILED' });
  } });
  await assert.rejects(coordinator.start(intent, { planDigest: context.planDigest, id: 'spawn-then-fail' }), { code: 'PROCESS_STOP_FAILED' });
  const recorded = coordinator.get('spawn-then-fail');
  assert.equal(recorded.ownsProcesses, true);
  assert.equal(recorded.processOwner.guardianPid, spawned.pid);
  assert.equal((await coordinator.verify('spawn-then-fail')).state, 'FAILED');
  const closed = once(spawned, 'close');
  assert.equal((await coordinator.stop('spawn-then-fail')).state, 'STOPPED');
  await closed;
  await absent(path.join(context.root, 'sessions/spawn-then-fail/workspace'));
});

test('falha ao liberar os recursos não esconde o erro do início: a sessão vira FAILED com o motivo real', async t => {
  const { coordinator, planDigest } = await setup(t, {
    reservePort: async () => ({ port: 4999, host: '127.0.0.1', release: async () => { throw Object.assign(new Error(), { code: 'EBUSY' }); } }),
    adapter: async () => { throw Object.assign(new Error(), { code: 'ADAPTER_BOOM' }); } });
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'release-fails' }), { code: 'ADAPTER_BOOM' });
  assert.equal(coordinator.get('release-fails').state, 'FAILED');
  assert.equal(coordinator.get('release-fails').reason, 'ADAPTER_BOOM');
});

test('adapter que lançou o guardião sem conseguir identificá-lo e falhou: a sessão continua dona de processos', async t => {
  const { coordinator, planDigest } = await setup(t, { adapter: async options => {
    await options.onSpawned({ guardianPid: 2 ** 22 + 12345 });
    throw Object.assign(new Error(), { code: 'PROCESS_STOP_FAILED' });
  } });
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'spawned-unidentified' }), { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get('spawned-unidentified').ownsProcesses, true);
});

test('adapter que falha sem lançar nada: a sessão não tem processos próprios e é excluível', async t => {
  const id = '77777777-7777-4777-8777-777777777777';
  const { coordinator, planDigest, root } = await setup(t, { adapter: async () => { throw Object.assign(new Error(), { code: 'PROCESS_STOP_FAILED' }); } });
  await assert.rejects(coordinator.start(intent, { planDigest, id: id }), { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get(id).ownsProcesses, false);
  assert.equal((await coordinator.verify(id)).state, 'STOPPED');
  const { removeSessions } = await import('../../../../src/contexts/housekeeping/application/sessions/remove-sessions.mjs');
  assert.deepEqual((await removeSessions({ root, sessionIds: [id] })).removed, [id]);
});

test('falha de limpeza durante inicialização sem processo identificado preserva o workspace até parar, e parar conclui', async t => {
  const { coordinator, planDigest, root } = await setup(t, {
    adapter: async () => { throw Object.assign(new Error(), { code: 'PROCESS_STOP_FAILED' }); },
  });
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'startup-cleanup-failed' }),
    { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get('startup-cleanup-failed').reason, 'PROCESS_STOP_FAILED');
  assert.equal(coordinator.get('startup-cleanup-failed').ownsProcesses, false);
  await access(path.join(root, 'sessions/startup-cleanup-failed/workspace'));
  assert.equal((await coordinator.stop('startup-cleanup-failed')).state, 'STOPPED');
  await absent(path.join(root, 'sessions/startup-cleanup-failed/workspace'));
});

test('falha ao parar processo lançado com resposta inválida mantém estado e workspace', async t => {
  const { coordinator, planDigest, root } = await setup(t, {
    adapter: async () => ({ readiness: 'INVALID', stop: async () => ({ status: 'FAILED' }) }),
  });
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'invalid-process' }),
    { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get('invalid-process').reason, 'PROCESS_STOP_FAILED');
  assert.equal(coordinator.get('invalid-process').state, 'FAILED');
  await assert.rejects(coordinator.stop('invalid-process'), { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get('invalid-process').state, 'STOP_FAILED');
  await access(path.join(root, 'sessions/invalid-process/workspace'));
});

test('porta fixa que ficou ocupada entre o plano e o Start falha com quem a usa, sem trocar de porta', async t => {
  const { dependencies, planDigest } = await setup(t);
  const asked = [];
  const coordinator = createSessionCoordinator({ ...dependencies,
    reservePort: async (_preferred, options) => { asked.push(options); throw new RunnerError('PORT_IN_USE'); },
    portConflict: async (_root, port) => ({ message: `A porta ${port} está em uso por python3 (pid 812).` }),
  });
  await assert.rejects(coordinator.start(intent, { planDigest, id: 'fixed-port-busy' }),
    error => error.code === 'PORT_IN_USE' && /A porta \d+ está em uso por python3 \(pid 812\)\./.test(failureMessage(error)));
  assert.deepEqual(asked, [{ fixed: true }]);
  assert.match(coordinator.get('fixed-port-busy').reasonDetail, /em uso por python3 \(pid 812\)/, 'the session says who holds the port, not only its log');
});

test('HOST do projeto chega ao processo com o valor do projeto; PORT e HOST do Runner não entram', async t => {
  const seen = [];
  const { coordinator, planDigest } = await setup(t, {
    materializer: async () => ({ configDigest: hash('validated-materialization-fixture'), env: { HOST: 'api.projeto.test' } }),
    adapter: async ({ env, port, portReservation }) => {
      seen.push(env);
      await portReservation.release();
      const completed = new Promise(() => {});
      return { port, serverUrl: `http://127.0.0.1:${port}`, readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed, stop: async () => ({ status: 'STOPPED' }) };
    },
  });
  const started = await coordinator.start(intent, { planDigest, id: 'host-env' });
  assert.equal(seen[0].HOST, 'api.projeto.test');
  assert.equal(seen[0].PORT, undefined);
  assert.equal(seen[0].MR_PORT, String(started.port));
  assert.equal(seen[0].MR_HOST, 'localhost');
  await started.stop();
});

// A registered project that provides `provides`; with a port, a session of it is already running there.
async function producerSession(root, name, provides, port) {
  const checkout = path.join(root, name);
  await mkdir(checkout);
  const git = await resolveBinary('git');
  const callGit = (...args) => execFileSync(git, ['-C', checkout, ...args], { encoding: 'utf8', timeout: 60000 }).trim();
  callGit('init', '-q');
  await writeFile(path.join(checkout, 'package.json'), JSON.stringify({ name, version: '1.0.0', scripts: { start: 'ng serve' } }));
  await writeFile(path.join(checkout, '.nvmrc'), NODE);
  await writeFile(path.join(checkout, 'angular.json'), JSON.stringify({ projects: { app: { projectType: 'application', targets: { serve: {}, build: {} } } } }));
  await writeFile(path.join(checkout, '.mobile-runner.json'), JSON.stringify({ schemaVersion: 3, environments: { dsv: { web: { scripts: ['start'] } } }, provides }));
  callGit('add', '--', '.');
  callGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'snapshot');
  const repository = await addRepository(checkout, root);
  const running = port ? await runningSession(root, repository.id, `http://127.0.0.1:${port}${provides.path}`) : null;
  return { repositoryId: repository.id, ...running };
}
async function runningSession(root, repositoryId, remoteUrl, state = 'RUNNING', intent) {
  const session = await createSession(root);
  await writeFile(path.join(session.root, 'session.json'), JSON.stringify({ ...session.state, state, stage: 'dsv', remoteUrl, repositoryId, ...(intent ? { intent } : {}) }));
  return { sessionId: session.state.id, remoteUrl };
}
const stateOf = async (root, id) => JSON.parse(await readFile(path.join(root, 'sessions', id, 'state.json'), 'utf8'));
const settleAdapter = seen => async ({ env, port, portReservation }) => {
  seen.push(env);
  await portReservation.release();
  return { port, serverUrl: `http://127.0.0.1:${port}`, readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed: new Promise(() => {}), stop: async () => ({ status: 'STOPPED' }) };
};
const linkedCoordinator = (context, linked, extra = {}) => {
  const digest = computeSessionPlanDigest(linked, context.plan().evidence);
  return { digest, coordinator: createSessionCoordinator({ ...context.dependencies, ...extra, planner: async () => ({ ...context.plan(), planDigest: digest }) }) };
};

test('projetos ligados já rodando: cada endereço chega só na variável do seu requires, a sessão do provedor é reaproveitada e continua depois de parar o app', async t => {
  const seen = [];
  const context = await setup(t, {
    contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }, { name: 'remote:second', variable: 'SECOND_URL' }] },
    adapter: settleAdapter(seen),
  });
  const first = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' }, 4301);
  const second = await producerSession(context.root, 'second', { name: 'remote:second', path: '/remoteEntry.js' }, 4302);
  const again = await producerSession(context.root, 'third', { name: 'remote:first', path: '/remoteEntry.js' });
  const own = project => ({ repositoryId: project.repositoryId, sourceMode: 'local' });
  const start = async (links, id) => {
    const { digest, coordinator } = linkedCoordinator(context, { ...intent, links }, { startLinked: async () => { throw new Error('um provedor rodando não se inicia de novo'); } });
    return coordinator.start({ ...intent, links }, { planDigest: digest, id });
  };
  const started = await start([own(first), own(second)], 'both');
  assert.equal(seen[0].FIRST_URL, first.remoteUrl);
  assert.equal(seen[0].SECOND_URL, second.remoteUrl);
  assert.deepEqual((await stateOf(context.root, 'both')).links, [{ repositoryId: first.repositoryId, sessionId: first.sessionId, startedHere: false, source: 'local', sourceMode: 'local' }, { repositoryId: second.repositoryId, sessionId: second.sessionId, startedHere: false, source: 'local', sourceMode: 'local' }]);
  await started.stop();
  assert.equal((await readSession(context.root, first.sessionId)).state.state, 'RUNNING');
  await assert.rejects(start([own(first), own(again)], 'twice'), { code: 'REMOTE_LINK_DUPLICATE' });
  assert.equal(seen.length, 1);
  const none = await start([], 'none');
  assert.equal(none.state, 'RUNNING');
  assert.equal(seen[1].FIRST_URL, undefined);
  await none.stop();
});

test('projeto ligado que não roda: inicia uma vez para vários apps ao mesmo tempo, entrega o endereço e, se não sobe, o app segue com o publicado e diz o motivo', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  const launched = [];
  let outcome = 'ok';
  const startLinked = async linkedIntent => {
    launched.push(linkedIntent);
    const ready = (async () => {
      await new Promise(resolve => setTimeout(resolve, 100));
      if (outcome === 'fail') throw new RunnerError('PORT_IN_USE');
      return runningSession(context.root, provider.repositoryId, 'http://127.0.0.1:4301/remoteEntry.js');
    })().then(({ sessionId, remoteUrl }) => ({ id: sessionId, remoteUrl }));
    return { id: 'provider', ready };
  };
  const linked = { ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  const [one, two] = await Promise.all(['one', 'two'].map(id => coordinator.start(linked, { planDigest: digest, id })));
  assert.equal(launched.length, 1);
  assert.deepEqual({ repositoryId: launched[0].repositoryId, stage: launched[0].stage, platform: launched[0].platform, sourceMode: launched[0].sourceMode, links: launched[0].links },
    { repositoryId: provider.repositoryId, stage: 'dsv', platform: 'web', sourceMode: 'local', links: undefined });
  assert.deepEqual(seen.map(env => env.FIRST_URL), ['http://127.0.0.1:4301/remoteEntry.js', 'http://127.0.0.1:4301/remoteEntry.js']);
  const flags = (await Promise.all(['one', 'two'].map(async id => (await stateOf(context.root, id)).links[0]))).map(link => link.startedHere).sort();
  assert.deepEqual(flags, [false, true]);
  await Promise.all([one.stop(), two.stop()]);
  assert.equal(launched.length, 1);
  outcome = 'fail';
  await runningSession(context.root, provider.repositoryId, 'http://127.0.0.1:4301/remoteEntry.js', 'STOPPED');
  for (const old of await listSessions(context.root)) if (old.repositoryId === provider.repositoryId && old.state === 'RUNNING') await writeFile(path.join(context.root, 'sessions', old.id, 'session.json'), JSON.stringify({ ...old, state: 'STOPPED' }));
  const host = await coordinator.start(linked, { planDigest: digest, id: 'failing' });
  assert.equal(host.state, 'RUNNING', 'o app sobe mesmo sem o projeto ligado');
  assert.equal(seen.at(-1).FIRST_URL, undefined, 'sem a variável, o app usa o endereço publicado do próprio código');
  assert.deepEqual((await stateOf(context.root, 'failing')).links.map(link => [link.sessionId, link.source]), [['provider', 'published']], 'a sessão do app guarda a do projeto que falhou, onde está a causa');
  const warning = (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'failing'), sessionId: 'failing', reader: true }).query({ channel: 'runner' })).find(event => event.code === 'LINKED_PROVIDER_FAILED');
  assert.equal(warning?.severity, 'warn');
  assert.match(warning.message, /Não foi possível iniciar .*first.*, que este app usa: A porta .* ocupada.* O app segue com .*first.* publicado/);
  assert.equal((await stateOf(context.root, 'failing')).links[0].fallbackReason, 'failed');
  await host.stop();
});

test('projeto ligado parado antes de ficar pronto: o vínculo existe desde o início e o log diz que foi parado, nunca "veja as linhas anteriores"', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  for (const old of await listSessions(context.root)) if (old.repositoryId === provider.repositoryId && old.state === 'RUNNING') await writeFile(path.join(context.root, 'sessions', old.id, 'session.json'), JSON.stringify({ ...old, state: 'STOPPED' }));
  let stopProvider;
  const startLinked = async () => ({ id: 'provider', ready: new Promise((_, reject) => { stopProvider = () => reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })); }) });
  const linked = { ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  const starting = coordinator.start(linked, { planDigest: digest, id: 'stopped-host' });
  let early;
  for (let attempt = 0; attempt < 300 && !early?.length; attempt++) { await new Promise(resolve => setTimeout(resolve, 50)); early = (await stateOf(context.root, 'stopped-host').catch(() => ({}))).links; }
  assert.deepEqual(early.map(link => [link.sessionId, link.source ?? 'local']), [['provider', 'local']], 'quem usa o projeto é conhecido enquanto ele ainda inicia');
  stopProvider();
  const host = await starting;
  assert.equal(host.state, 'RUNNING');
  const link = (await stateOf(context.root, 'stopped-host')).links[0];
  assert.deepEqual([link.source, link.fallbackReason], ['published', 'stopped']);
  const warning = (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'stopped-host'), sessionId: 'stopped-host', reader: true }).query({ channel: 'runner' })).find(event => event.code === 'LINKED_PROVIDER_FAILED');
  assert.match(warning.message, /foi parado antes de ficar pronto\. O app segue com .*first.* publicado/);
  assert.doesNotMatch(warning.message, /linhas anteriores/);
  await host.stop();
});

test('projeto ligado em outra versão é outra sessão: a em execução segue, cada versão inicia uma vez e uma ref apagada falha com o nome dele', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  const git = await resolveBinary('git');
  for (const branch of ['feat/x', 'feat/y']) execFileSync(git, ['-C', path.join(context.root, 'first'), 'branch', branch], { timeout: 60000 });
  const old = await runningSession(context.root, provider.repositoryId, 'http://127.0.0.1:4301/remoteEntry.js');
  await writeFile(path.join(context.root, 'sessions', old.sessionId, 'session.json'), JSON.stringify({ ...JSON.parse(await readFile(path.join(context.root, 'sessions', old.sessionId, 'session.json'), 'utf8')), intent: { sourceMode: 'ref', ref: 'develop' } }));
  const launched = [];
  const startLinked = async linkedIntent => {
    launched.push(linkedIntent);
    const { sessionId, remoteUrl } = await runningSession(context.root, provider.repositoryId, `http://127.0.0.1:${4400 + launched.length}/remoteEntry.js`, 'RUNNING', linkedIntent);
    return { id: sessionId, ready: Promise.resolve({ id: sessionId, remoteUrl }) };
  };
  const on = ref => ({ ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'ref', ref }] });
  const digestOf = linked => computeSessionPlanDigest(linked, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, startLinked, planner: async linked => ({ ...context.plan(), planDigest: digestOf(linked) }) });
  const begin = (linked, id) => coordinator.start(linked, { planDigest: digestOf(linked), id });
  const [one, two, three] = await Promise.all([begin(on('feat/x'), 'x1'), begin(on('feat/x'), 'x2'), begin(on('feat/y'), 'y1')]);
  assert.deepEqual(launched.map(item => [item.sourceMode, item.ref]).sort(), [['ref', 'feat/x'], ['ref', 'feat/y']]);
  assert.equal((await readSession(context.root, old.sessionId)).state.state, 'RUNNING');
  assert.deepEqual((await stateOf(context.root, 'y1')).links.map(link => [link.sourceMode, link.ref]), [['ref', 'feat/y']]);
  await Promise.all([one.stop(), two.stop(), three.stop()]);
  const failed = await begin(on('apagada'), 'gone').catch(error => error);
  assert.equal(failed.code, 'LINKED_PROVIDER_FAILED');
  assert.match(failureMessage(failed), /Não foi possível iniciar .*first.*, que este app usa: .*apagada/);
  assert.equal(launched.length, 2);
});

test('provedor que parou com o app rodando: relink o inicia de novo e a ligação passa a apontar para a sessão nova', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  const launched = [];
  const startLinked = async linkedIntent => {
    launched.push(linkedIntent);
    const { sessionId, remoteUrl } = await runningSession(context.root, provider.repositoryId, `http://127.0.0.1:${4400 + launched.length}/remoteEntry.js`);
    return { id: sessionId, ready: Promise.resolve({ id: sessionId, remoteUrl }) };
  };
  const linked = { ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  const consumer = await coordinator.start(linked, { planDigest: digest, id: 'relinked' });
  const [before] = (await stateOf(context.root, 'relinked')).links;
  assert.equal(before.startedHere, true);
  const stopped = JSON.parse(await readFile(path.join(context.root, 'sessions', before.sessionId, 'session.json'), 'utf8'));
  await writeFile(path.join(context.root, 'sessions', before.sessionId, 'session.json'), JSON.stringify({ ...stopped, state: 'STOPPED' }));
  await coordinator.relink('relinked', provider.repositoryId);
  assert.equal(launched.length, 2);
  const [after] = (await stateOf(context.root, 'relinked')).links;
  assert.notEqual(after.sessionId, before.sessionId);
  assert.equal(after.startedHere, true);
  await consumer.stop();
});

test('app nativo ligado a vários projetos: uma ponte para cada ligação, todas fechadas quando a sessão falha', async t => {
  const up = port => new Promise(resolve => createConnection({ port, host: '127.0.0.1' }).once('connect', function () { this.destroy(); resolve(true); }).once('error', () => resolve(false)));
  let routes;
  const context = await setup(t, {
    contract: { environments: { dsv: { web: { scripts: ['start'] }, android: { scripts: ['start'] } } },
      requires: [{ name: 'remote:first', variable: 'FIRST_URL' }, { name: 'remote:second', variable: 'SECOND_URL' }] },
    installDependencies: async (workspace, node, registry) => ({ key: (await dependencyKey(workspace, node.version, registry)).key }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [], reversePort: async () => async () => {} },
    nativeBuilder: async () => { routes = await Promise.all([14301, 14302].map(up)); throw new RunnerError('NATIVE_BUILD_FAILED'); },
  });
  const first = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' }, 4301);
  const second = await producerSession(context.root, 'second', { name: 'remote:second', path: '/remoteEntry.js' }, 4302);
  const linked = { ...intent, platform: 'android', sourceMode: 'local', links: [first, second].map(project => ({ repositoryId: project.repositoryId, sourceMode: 'local' })) };
  delete linked.ref;
  const digest = computeSessionPlanDigest(linked, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  await assert.rejects(coordinator.start(linked, { planDigest: digest, id: 'native-links' }), { code: 'NATIVE_BUILD_FAILED' });
  assert.deepEqual(routes, [true, true]);
  assert.deepEqual(await Promise.all([14301, 14302].map(up)), [false, false]);
  await coordinator.stopAll();
});

test('Live Reload: o que a pasta tem sem commit já está na cópia quando os scripts do projeto rodam', async t => {
  let seen;
  const { checkout, commitSha, dependencies } = await setup(t);
  const localIntent = { repositoryId: ID, stage: 'dsv', platform: 'web', variant: '', sourceMode: 'local' };
  const evidence = (await dependencies.planner()).evidence;
  const planDigest = computeSessionPlanDigest(localIntent, evidence);
  await mkdir(path.join(checkout, 'src'), { recursive: true });
  await writeFile(path.join(checkout, 'src', 'environment.ts'), "export const environment = { verbose: true };\n");
  const coordinator = createSessionCoordinator({ ...dependencies,
    planner: async () => ({ status: 'READY', planDigest, evidence, items: [{ id: 'workspace', status: 'ok' }, { id: 'config', status: 'ok' }] }),
    adapter: async options => { seen = await readFile(path.join(options.workspace, 'src', 'environment.ts'), 'utf8').catch(() => null); return dependencies.adapter(options); } });
  const started = await coordinator.start(localIntent, { planDigest, id: 'live-order' });
  assert.equal(started.commitSha, commitSha);
  assert.equal(seen, 'export const environment = { verbose: true };\n');
  assert.equal((await started.stop()).state, 'STOPPED');
});

const nativeLive = (t, overrides) => setup(t, {
  contract: { environments: { dsv: { web: { scripts: ['start'] }, android: { scripts: ['start'] } } } },
  installDependencies: async (workspace, node, registry) => ({ key: (await dependencyKey(workspace, node.version, registry)).key }),
  devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {} },
  ...overrides,
});
const androidLive = context => {
  const live = { ...intent, platform: 'android', sourceMode: 'local' };
  delete live.ref;
  const digest = computeSessionPlanDigest(live, context.plan().evidence);
  return { live, digest, coordinator: createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) }) };
};

test('servidor do Live Reload que cai durante o build: a sessão falha com a causa, não chega a RUNNING sem app', async t => {
  let context;
  context = await nativeLive(t, {
    nativeBuilder: async () => { while (!context.stats.finished.size) await new Promise(resolve => setTimeout(resolve, 5)); for (const complete of context.stats.finished.values()) complete({ status: 'EXITED' }); await new Promise(resolve => setTimeout(resolve, 30)); return {}; },
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
  });
  const { live, digest, coordinator } = androidLive(context);
  await assert.rejects(coordinator.start(live, { planDigest: digest, id: 'server-died' }), { code: 'MFE_PROCESS_EXITED' });
  assert.equal(coordinator.get('server-died').state, 'FAILED');
  assert.equal(coordinator.get('server-died').reason, 'MFE_PROCESS_EXITED');
  await coordinator.stopAll();
});

test('Live Reload nativo: a segunda sessão com o mesmo código nativo reaproveita o app e diz isso no log; compilar uma vez só', async t => {
  let builds = 0;
  let context;
  context = await nativeLive(t, {
    files: { 'android/app/build.gradle': 'android { namespace "br.com.exemplo.app" }' },
    reservePort: async () => ({ port: 4301, host: '127.0.0.1', release: async () => {} }),
    nativeBuilder: async () => { builds++; return {}; },
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
    artifactCollector: async ({ sessionId }) => {
      const file = path.join(context.root, `app-${sessionId}.apk`);
      await writeFile(file, 'binario do app');
      return { file, kind: 'apk', sha256: hash('binario do app'), bytes: 14, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } };
    },
  });
  const live = { ...intent, platform: 'android', sourceMode: 'local' };
  delete live.ref;
  const digest = computeSessionPlanDigest(live, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const messages = id => sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', id), sessionId: id, reader: true }).query({ channel: 'runner' }).then(events => events.filter(event => /^PHASE_BUILD/.test(event.code ?? '')).map(event => event.message));
  const first = await coordinator.start(live, { planDigest: digest, id: 'native-a' });
  await first.stop();
  const second = await coordinator.start(live, { planDigest: digest, id: 'native-b' });
  assert.equal(builds, 1);
  assert.match((await messages('native-b'))[0], /^App nativo igual ao da sessão anterior: reaproveitado/);
  assert.equal(second.artifact.file, first.artifact.file);
  await second.stop();
});

test('primeira tela pedida depois do prazo: o aviso de falha vira ativo na hora, com evento de sessão e uma linha que diz quanto atrasou', async t => {
  let requests = 0;
  const context = await nativeLive(t, {
    reservePort: async () => ({ port: 4302, host: '127.0.0.1', release: async () => {} }),
    nativeBuilder: async () => ({}),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
  });
  const live = { ...intent, platform: 'android', sourceMode: 'local' };
  delete live.ref;
  const digest = computeSessionPlanDigest(live, context.plan().evidence);
  const changes = [];
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, firstScreenWatchMs: 10, firstScreenLimitMs: 300, planner: async () => ({ ...context.plan(), planDigest: digest }),
    shareProxy: async options => ({ ...(await startShareProxy(options)), requests: () => requests, lastRequestAt: () => Date.now() }),
    onChange: id => changes.push([id, coordinator.get(id)?.deviceRequests, coordinator.get(id)?.liveIssue]) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(live, { planDigest: digest, id: 'late-first' });
  assert.notEqual(liveReloadOf(coordinator.get('late-first')).state, 'FAILED', 'um app que demora a abrir ainda não falhou');
  const told = () => changes.some(([, , issue]) => issue === 'APP_FIRST_SCREEN_TIMEOUT');
  for (let i = 0; i < 200 && !told(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(liveReloadOf(coordinator.get('late-first')).state, 'FAILED');
  assert.ok(told(), 'a falha também sai como evento');
  const before = changes.length;
  requests = 3;
  for (let i = 0; i < 200 && changes.length === before; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(changes.at(-1)[1], 3, 'o evento já leva o contador novo');
  assert.equal(liveReloadOf(coordinator.get('late-first')).state, 'ACTIVE');
  const events = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'late-first'), sessionId: 'late-first', reader: true }).query({ channel: 'runner' });
  assert.match(events.find(event => event.code === 'APP_FIRST_SCREEN_LATE').message, /^O app pediu a primeira tela \d+ s depois do esperado\./);
  await started.stop();
});

test('ligar aparelho pelo agente usa o mesmo DNS da tela: o emulador Android sobe com o DNS local, o iPhone sem', async t => {
  const calls = [];
  const context = await setup(t);
  const coordinator = createSessionCoordinator({ ...context.dependencies, startDns: async () => ({ stop: async () => {} }),
    devices: { ensureTarget: async (platform, device, options) => { calls.push([platform, device, options.dnsServers]); return { id: 'emulator-5554' }; } } });
  await coordinator.bootDevice('android', 'avd:Pixel');
  await coordinator.bootDevice('ios', 'AAAAAAAA-0000-0000-0000-000000000001');
  assert.deepEqual(calls, [['android', 'avd:Pixel', ['127.0.0.1']], ['ios', 'AAAAAAAA-0000-0000-0000-000000000001', []]]);
  await coordinator.stopAll();
});

test('parar que falhou não prende a sessão em Parando: parar de novo tenta de novo e termina', async t => {
  let attempts = 0;
  const context = await setup(t);
  const coordinator = createSessionCoordinator({ ...context.dependencies, adapter: async options => {
    const server = await context.dependencies.adapter(options);
    return { ...server, stop: async () => (++attempts === 1 ? { status: 'FAILED' } : server.stop()) };
  } });
  const result = await coordinator.start(intent, { planDigest: context.planDigest, id: 'stop-twice' });
  await assert.rejects(coordinator.stop(result.id), { code: 'PROCESS_STOP_FAILED' });
  assert.equal(coordinator.get(result.id).state, 'STOP_FAILED');
  assert.equal((await coordinator.stop(result.id)).state, 'STOPPED');
  assert.equal(attempts, 2);
});

test('depois do launch o monitor mostra "App fechado" e "Aparelho desconectado" na sessão e não fecha nada', async t => {
  const readings = [];
  let terminated = false;
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true,
      terminateApp: async () => { terminated = true; }, appStatus: async () => readings.shift() ?? 'OPEN' },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, appMonitorMs: 5, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'monitored' });
  assert.equal(coordinator.get('monitored').appStatus, 'OPEN', 'Em execução só vale com o app aberto no aparelho');
  const until = async expected => { for (let i = 0; i < 400 && coordinator.get('monitored').appStatus !== expected; i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(coordinator.get('monitored').appStatus, expected); };
  readings.push('CLOSED', 'CLOSED'); await until('CLOSED');
  readings.push('DEVICE_LOST', 'DEVICE_LOST'); await until('DEVICE_LOST');
  readings.push('OPEN', 'OPEN'); await until('OPEN');
  assert.equal(coordinator.get('monitored').state, 'RUNNING');
  assert.equal(terminated, false);
  await started.stop();
});

test('o aparelho que volta depois de perdido reaplica as rotas USB e avisa para o controle e a tela recomeçarem', async t => {
  const readings = [], reversed = [], back = [];
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'R58M12345AB', name: 'Emulador' }), listTargets: async () => [{ id: 'R58M12345AB', name: 'Emulador' }], reversePort: async (id, port) => { reversed.push(`${id}:${port}`); return async () => {}; },
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true,
      terminateApp: async () => {}, appStatus: async () => readings.shift() ?? 'OPEN' },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, appMonitorMs: 5, onDeviceBack: id => { back.push(id); }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'returning' });
  const until = async expected => { for (let i = 0; i < 400 && coordinator.get('returning').appStatus !== expected; i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(coordinator.get('returning').appStatus, expected); };
  readings.push('DEVICE_LOST', 'DEVICE_LOST'); await until('DEVICE_LOST');
  assert.deepEqual(back, []);
  const before = reversed.length;
  readings.push('OPEN', 'OPEN'); await until('OPEN');
  for (let i = 0; i < 100 && !back.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(back, ['returning']);
  assert.ok(before > 0, 'a sessão com cabo abriu rota');
  assert.ok(reversed.length > before, 'a rota volta junto com o aparelho');
  await started.stop();
});

test('página do app perdida com o app aberto vira "A página do app parou" depois do prazo, volta ao reconectar e nada é fechado', async t => {
  let page, running = true, terminated = false;
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => running, terminateApp: async () => { terminated = true; } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, pageStoppedMs: 30, observeApp: options => { page = options.onPage; return { stop: async () => {} }; }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'paged' });
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  page(false); page(true); await pause(80);
  assert.equal(coordinator.get('paged').appStatus, 'OPEN', 'recarregar a página é uma perda curta: não é queda');
  page(false); await pause(80);
  assert.equal(coordinator.get('paged').appStatus, 'PAGE_STOPPED');
  const logs = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'paged'), sessionId: 'paged', reader: true }).query({ channel: 'runner' });
  assert.ok(logs.some(event => event.code === 'APP_PAGE_STOPPED' && event.severity === 'warn'));
  page(true); await pause(30);
  assert.equal(coordinator.get('paged').appStatus, 'OPEN');
  running = false; page(false); await pause(80);
  assert.equal(coordinator.get('paged').appStatus, 'OPEN', 'com o app fechado quem fala é o monitor do app, não a página');
  assert.equal(terminated, false);
  await started.stop();
});

// An app a session installed depends on the Runner: it leaves the device when the session stops, except what the person did not allow to erase.
const removalRun = async (t, id, launched) => {
  const removed = [];
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => launched, screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {},
      uninstallApp: async (...args) => { removed.push(args.slice(0, 3)); return true; } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, observeApp: () => ({ stop: async () => {} }), planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id });
  await started.stop();
  const logs = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', id), sessionId: id, reader: true }).query({ channel: 'runner' });
  return { removed, logs };
};

test('ao parar, o app que a sessão instalou sai do aparelho e o log diz isso', async t => {
  const { removed, logs } = await removalRun(t, 'removal', { pid: 1 });
  assert.deepEqual(removed, [['android', 'emulator-5554', 'br.com.exemplo.app']]);
  assert.match(logs.find(event => event.code === 'APP_REMOVED').message, /O app foi removido de Emulador/);
});

test('o app de loja que a pessoa não deixou apagar fica no aparelho ao parar', async t => {
  const { removed, logs } = await removalRun(t, 'kept', { pid: 1, kept: 'store' });
  assert.deepEqual(removed, []);
  assert.equal(logs.some(event => event.code === 'APP_REMOVED'), false);
});

test('boot só é dado como falho quando a captura da tela fica em branco; erro de console do boot, sozinho, não avisa nada', async t => {
  const png = size => { const bytes = Buffer.alloc(size); bytes.writeUInt32BE(1080, 16); bytes.writeUInt32BE(2400, 20); return bytes; };
  const run = async (name, frame, console) => {
    let page;
    const context = await nativeLive(t, {
      nativeBuilder: async () => ({}),
      artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
      devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
        installAndLaunch: async () => ({ pid: 1 }), screenshot: async (_platform, _id, file) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, frame()); }, stillRunning: async () => true, terminateApp: async () => {} },
    });
    const branch = { ...intent, platform: 'android' };
    const digest = computeSessionPlanDigest(branch, context.plan().evidence);
    const coordinator = createSessionCoordinator({ ...context.dependencies, renderCheck: { intervalMs: 1, limitMs: 30 }, planner: async () => ({ ...context.plan(), planDigest: digest }),
      observeApp: options => { page = options; return { stop: async () => {} }; } });
    t.after(() => coordinator.stopAll());
    const started = coordinator.start(branch, { planDigest: digest, id: name });
    for (let i = 0; i < 400 && !page; i++) await new Promise(resolve => setTimeout(resolve, 10));
    if (console) await page.record([{ kind: 'console', level: 'error', text: console, ts: new Date().toISOString() }]);
    const settled = await started;
    await new Promise(resolve => setTimeout(resolve, 250));
    const events = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', name), sessionId: name, reader: true }).query({ channel: 'runner' });
    await settled.stop();
    return events.filter(event => /^APP_(BOOT_ERROR|SCREEN_NOT_RENDERED)$/.test(event.code ?? ''));
  };
  const stack = '@http://127.0.0.1:14200/lib.js:135273:12\nrun@http://127.0.0.1:14200/src_bootstrap_ts.js:66810:53';
  assert.deepEqual(await run('rendered', () => png(120000), stack), [], 'a tela desenhou: o erro é só um log da página');
  const blank = await run('blank', () => png(30), stack);
  assert.deepEqual(blank.map(event => event.code), ['APP_SCREEN_NOT_RENDERED']);
  assert.match(blank[0].message, /Último erro do console: .*\(lib\.js:135273\)/);
});

test('Testar uma branch sem servidor web no ambiente: o app abre completo e só observado; o observador entra só na cópia de build, e a sessão recebe o que o app relata', async t => {
  const embedded = {};
  const context = await nativeLive(t, {
    contract: { environments: { dsv: { android: { scripts: ['start'] } } } },
    nativeBuilder: async ({ work, beforeCompile }) => {
      const assets = path.join(work, 'android/app/src/main/assets');
      await mkdir(path.join(assets, 'public'), { recursive: true });
      await writeFile(path.join(assets, 'public/index.html'), '<!doctype html><html><head><title>x</title></head><body></body></html>');
      await writeFile(path.join(assets, 'capacitor.config.json'), '{"appId":"br.com.exemplo.app"}');
      await mkdir(path.join(work, 'android/app/src/main'), { recursive: true });
      await writeFile(path.join(work, 'android/app/src/main/AndroidManifest.xml'), '<manifest><application></application></manifest>');
      embedded.work = work;
      embedded.before = await readFile(path.join(assets, 'public/index.html'), 'utf8');
      await beforeCompile();
      embedded.after = await readFile(path.join(assets, 'public/index.html'), 'utf8');
      embedded.script = await readFile(path.join(assets, 'public/__runner-observe.js'), 'utf8');
      return {};
    },
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {} },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const steps = [];
  const coordinator = createSessionCoordinator({ ...context.dependencies, onStep: (id, step) => steps.push([id, step.name]), planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'observed-branch' });
  assert.ok(!embedded.before.includes('__runnerObserve'));
  assert.ok(embedded.after.includes('<script src="__runner-observe.js"></script>'), 'o observador entra como arquivo do app, que a CSP estrita deixa rodar');
  assert.ok(embedded.script.includes('__runnerObserve'));
  assert.ok(!embedded.after.includes('/__runner/agent/') && !embedded.script.includes('/__runner/agent/'), 'sem sino do inspetor no app empacotado');
  const config = JSON.parse(await readFile(path.join(embedded.work, 'android/app/src/main/assets/capacitor.config.json'), 'utf8'));
  assert.equal(config.server, undefined, 'o app continua empacotado, sem server.url');
  const appUrl = /post\('(http:\/\/[^']+)'/.exec(embedded.script)?.[1];
  assert.match(appUrl, /^http:\/\/127\.0\.0\.1:\d+\/__runner\/observe\//, 'o emulador alcança o Mac pelo adb reverse, em endereço seguro');
  const url = appUrl;
  assert.equal((await fetch(url.replace(/\/[^/]+$/, '/errado'), { method: 'POST', body: '{}' })).status, 404);
  const sent = await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ events: [{ kind: 'console', level: 'log', text: 'olá do app' }] }) });
  assert.equal(sent.status, 204);
  await fetch(url, { method: 'POST', body: JSON.stringify({ events: [{ kind: 'step', action: 'tap', name: 'Entrar' }, { kind: 'console', level: 'log', text: 'entrou' }] }) });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(steps, [['observed-branch', 'Entrar']], 'cada toque conta uma vez só');
  await started.stop();
  await assert.rejects(fetch(url, { method: 'POST', body: '{}' }));
});

test('Instalar uma Branch: mesmo build e instalação, sem observador, sem observação e sem sessão aberta', async t => {
  const installs = [];
  let builtWithObserver = null, terminated = false, observed = false;
  const context = await nativeLive(t, {
    nativeBuilder: async options => { builtWithObserver = Boolean(options.beforeCompile); return {}; },
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    observeApp: () => { observed = true; return { stop: async () => {} }; },
    packageReader: async () => ({ kind: 'apk', appId: 'br.com.exemplo.app', abis: [], minSdk: 24 }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      deviceFacts: async () => ({ platform: 'android', abis: ['x86_64'], sdk: 34 }), osVersion: async () => 'Android 14',
      installApp: async (...args) => { installs.push(args); }, launchApp: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => { terminated = true; } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const done = await coordinator.installBranch(branch, { planDigest: digest, id: 'install-branch' });
  assert.equal(builtWithObserver, false, 'a cópia de build sai exatamente como o projeto gera');
  assert.equal(observed, false);
  assert.equal(terminated, false, 'o app continua no aparelho');
  assert.equal(installs.length, 1);
  assert.equal(done.state, 'STOPPED');
  assert.deepEqual(done.installed.device, { id: 'emulator-5554', name: 'Emulador', os: 'Android 14' });
  assert.equal(done.commitSha, context.plan().evidence.commitSha);
  assert.equal(coordinator.get('install-branch').install, true);
  await assert.rejects(coordinator.installBranch({ ...branch, sourceMode: 'local', ref: undefined }, { planDigest: digest, id: 'install-live' }), { code: 'INSTALL_BRANCH_REQUIRED' });
});

const shells = {
  android: { files: { 'android/app/build.gradle': 'android { namespace "br.com.exemplo.app" }' }, config: 'android/app/src/main/assets/capacitor.config.json', device: { id: 'emulator-5554', name: 'Emulador' },
    shell: { 'android/app/src/main/assets/capacitor.config.json': '{"appId":"br.com.exemplo.app"}', 'android/app/src/main/AndroidManifest.xml': '<manifest><application></application></manifest>' } },
  ios: { files: { 'ios/App/App/Info.plist': '<plist><dict></dict></plist>' }, config: 'ios/App/App/capacitor.config.json', device: { id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 16' },
    shell: { 'ios/App/App/capacitor.config.json': '{"appId":"br.com.exemplo.app"}', 'ios/App/App/Info.plist': '<plist><dict></dict></plist>' } },
};
const testingContract = { environments: { dsv: { web: { scripts: ['start'] }, android: { scripts: ['start'] }, ios: { scripts: ['start'] } } }, requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] };

/** A phone session of Testar uma branch: the build is stubbed, and what the app was pointed at is recorded so the test can read it. */
async function testingOnPhone(t, platform, { builder, seen = [], extra = {}, deviceExtra = {} } = {}) {
  const shell = shells[platform];
  const built = [], stops = [];
  let context;
  context = await setup(t, { contract: testingContract, files: shell.files,
    installDependencies: async (workspace, node, registry) => ({ key: (await dependencyKey(workspace, node.version, registry)).key }),
    reservePort: async () => ({ port: 4301, host: '127.0.0.1', release: async () => {} }),
    adapter: async args => ({ ...await settleAdapter(seen)(args), stop: async () => { stops.push(args.port); return { status: 'STOPPED' }; } }),
    nativeBuilder: async options => {
      for (const [name, text] of Object.entries(shell.shell)) { await mkdir(path.dirname(path.join(options.work, name)), { recursive: true }); await writeFile(path.join(options.work, name), text); }
      await builder?.(options);
      await options.beforeCompile();
      built.push(JSON.parse(await readFile(path.join(options.work, shell.config), 'utf8')));
      return {};
    },
    artifactCollector: async ({ sessionId }) => {
      const kind = platform === 'android' ? 'apk' : 'app';
      const file = path.join(context.root, `app-${sessionId}.${kind}`);
      if (kind === 'app') { await mkdir(file, { recursive: true }); await writeFile(path.join(file, 'Info'), 'binario do app'); } else await writeFile(file, 'binario do app');
      const { sha256, bytes } = await artifactDigest(file, kind);
      return { file, kind, sha256, bytes, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } };
    },
    observeApp: () => ({ stop: async () => {} }),
    devices: { ensureTarget: async () => shell.device, listTargets: async () => [shell.device], reversePort: async () => async () => {}, installAndLaunch: async () => ({ pid: 1 }),
      screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN', ...deviceExtra },
    ...extra });
  const git = await resolveBinary('git');
  const run = (...args) => execFileSync(git, ['-C', context.checkout, ...args], { encoding: 'utf8', timeout: 60000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
  const shas = { main: context.commitSha };
  const branch = async name => {
    run('checkout', '-q', '-b', name);
    await writeFile(path.join(context.checkout, `${name.replace('/', '-')}.txt`), name);
    run('add', '-A'); run('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', name);
    shas[name] = run('rev-parse', 'HEAD');
    run('checkout', '-q', 'main');
  };
  const planner = async given => {
    const evidence = { ...context.plan().evidence, commitSha: shas[given.ref] };
    return { ...context.plan(), evidence, planDigest: computeSessionPlanDigest(given, evidence) };
  };
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, planner });
  t.after(() => coordinator.stopAll());
  const begin = (ref, id, extraIntent = {}) => {
    const given = { ...intent, platform, ref, ...extraIntent };
    return coordinator.start(given, { planDigest: computeSessionPlanDigest(given, { ...context.plan().evidence, commitSha: shas[ref] }), id });
  };
  return { context, coordinator, begin, branch, built, seen, run, stops };
}

for (const platform of ['android', 'ios']) {
  test(`Testar uma branch no ${platform === 'android' ? 'Android' : 'iPhone'}: o app abre pela rota do Runner, sem sincronizar arquivos, e trocar de branch não compila o app nativo de novo`, { skip: platform === 'ios' && process.platform !== 'darwin' && 'só no macOS' }, async t => {
    const { context, begin, branch, built } = await testingOnPhone(t, platform);
    await branch('feat/login');
    const first = await begin('main', 'testing-a');
    assert.equal(first.state, 'RUNNING');
    assert.equal(first.sourceMode, 'ref');
    assert.equal(first.live, 'ACTIVE', 'a rota do Runner está no ar, como no Live Reload');
    assert.equal(liveReloadOf({ state: first.state, sourceMode: 'ref', live: first.live }).state, 'ACTIVE');
    assert.match(built[0].server.url, /^http:\/\/[^/]+:\d+\//, 'o app é uma casca que carrega as telas do Runner');
    assert.equal(built[0].server.cleartext, true);
    await writeFile(path.join(context.checkout, 'depois-de-iniciar.txt'), 'x');
    await new Promise(resolve => setTimeout(resolve, 300));
    await assert.rejects(access(path.join(context.root, 'sessions', 'testing-a', 'workspace', 'depois-de-iniciar.txt')), { code: 'ENOENT' }, 'a branch é fixa: nada da pasta chega à cópia');
    await first.stop();
    const second = await begin('feat/login', 'testing-b');
    assert.equal(second.state, 'RUNNING');
    assert.equal(built.length, 1, 'a casca do app não muda com a versão do código: trocar de branch reaproveita o app');
    const messages = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'testing-b'), sessionId: 'testing-b', reader: true }).query({ channel: 'runner' });
    assert.match(messages.find(event => event.code === 'PHASE_BUILD_REUSED')?.message ?? '', /^App nativo igual ao da sessão anterior: reaproveitado/);
    assert.ok((await readFile(path.join(context.root, 'sessions', 'testing-b', 'workspace', 'feat-login.txt'), 'utf8')) === 'feat/login', 'a cópia é a da branch escolhida');
    await second.stop();
  });

  test(`Testar uma branch no ${platform === 'android' ? 'Android' : 'iPhone'} com projeto ligado de outra branch: o app recebe o endereço da ponte, não o do projeto`, async t => {
    const seen = [];
    const { context, begin, coordinator } = await testingOnPhone(t, platform, { seen });
    const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
    const git = await resolveBinary('git');
    execFileSync(git, ['-C', path.join(context.root, 'first'), 'branch', 'feat/x'], { timeout: 60000 });
    const direct = 'http://127.0.0.1:4455/remoteEntry.js';
    const launched = [];
    const startLinked = async linkedIntent => {
      launched.push(linkedIntent);
      const { sessionId } = await runningSession(context.root, provider.repositoryId, direct, 'RUNNING', linkedIntent);
      return { id: sessionId, ready: Promise.resolve({ id: sessionId, remoteUrl: direct }) };
    };
    const linked = { ...intent, platform, links: [{ repositoryId: provider.repositoryId, sourceMode: 'ref', ref: 'feat/x' }] };
    const digest = computeSessionPlanDigest(linked, context.plan().evidence);
    const withLinks = createSessionCoordinator({ ...context.dependencies, startLinked, firstScreenMs: 50, planner: async () => ({ ...context.plan(), planDigest: digest }) });
    t.after(() => withLinks.stopAll());
    const started = await withLinks.start(linked, { planDigest: digest, id: 'testing-linked' });
    assert.equal(started.state, 'RUNNING');
    assert.deepEqual(launched.map(item => [item.sourceMode, item.ref]), [['ref', 'feat/x']]);
    assert.notEqual(seen[0].FIRST_URL, direct);
    assert.match(seen[0].FIRST_URL, /\/remoteEntry\.js$/);
    assert.deepEqual((await stateOf(context.root, 'testing-linked')).links.map(link => [link.sourceMode, link.ref]), [['ref', 'feat/x']]);
    await started.stop();
    await coordinator.stopAll();
  });
}

test('Testar uma branch no celular: parar no meio do build fecha a rota e o servidor, sem deixar sessão para trás', async t => {
  const building = Promise.withResolvers();
  const { coordinator, begin, built, stops } = await testingOnPhone(t, 'android', {
    builder: async ({ signal }) => { building.resolve(); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })); },
  });
  const starting = begin('main', 'testing-stopped');
  starting.catch(() => {});
  await building.promise;
  await coordinator.stop('testing-stopped');
  await assert.rejects(starting);
  assert.equal(coordinator.get('testing-stopped').state, 'STOPPED');
  assert.equal(built.length, 0);
  assert.equal(stops.length, 1, 'o servidor de desenvolvimento parou');
});

test('Testar uma branch no celular: parar fecha a rota; sem o Runner o app não encontra mais as telas', async t => {
  const { begin, built } = await testingOnPhone(t, 'android');
  const started = await begin('main', 'testing-closed');
  const url = built[0].server.url;
  await started.stop();
  await assert.rejects(fetch(url), 'o app avisa que perdeu o Runner: a rota não responde mais');
});

test('Testar uma branch num iPhone físico: o endereço do Mac vai no app, e a rede que muda refaz a rota e o app, como no Live Reload', async t => {
  const hosts = [{ kind: 'ipv4', host: '192.168.0.10', bind: '127.0.0.1' }, { kind: 'ipv4', host: '192.168.0.77', bind: '127.0.0.1' }];
  let index = 0;
  const changed = Promise.withResolvers();
  const device = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
  const { coordinator, begin, built } = await testingOnPhone(t, 'ios', {
    deviceExtra: { ensureTarget: async () => device, listTargets: async () => [device] },
    extra: { deviceHost: async () => hosts[Math.min(index, hosts.length - 1)], networkPollMs: 20, hostResolves: async () => true },
  });
  const started = await begin('main', 'testing-network');
  assert.match(built[0].server.url, /^http:\/\/192\.168\.0\.10:/);
  index = 1;
  const wait = async () => { for (let tries = 0; tries < 100 && built.length < 2; tries++) await new Promise(resolve => setTimeout(resolve, 50)); changed.resolve(); };
  await wait();
  await changed.promise;
  assert.equal(built.length, 2, 'o app foi preparado de novo com o endereço novo');
  assert.match(built[1].server.url, /^http:\/\/192\.168\.0\.77:/);
  await started.stop();
  await coordinator.stopAll();
});

// VPN liga → desliga → liga durante a mesma sessão. Ligada, a VPN coloca a rede local no túnel dela: a rota do sistema a julga desviada e a LAN deixa de servir.
const vpnPhases = ['on', 'off', 'on'];
const lanWith = vpn => vpn === 'on' ? { kind: 'ipv6', host: '2804-14d-5c20-5e88-1-2-3-4.sslip.io', address: '2804:14d:5c20:5e88:1:2:3:4', bind: '127.0.0.1', iface: 'en0', viaVpn: true } : { kind: 'ipv4', host: '192.168.0.10', bind: '127.0.0.1', iface: 'en0' };
const until = async (condition, what) => { for (let tries = 0; tries < 200 && !condition(); tries++) await new Promise(resolve => setTimeout(resolve, 25)); assert.ok(condition(), what); };
const routeStatus = async url => { const { origin } = new URL(url); return (await fetch(`${origin}/main.js`, { redirect: 'manual' })).status; };

for (const audience of ['android-adb-reverse', 'ios-device-reverse']) {
  test(`VPN liga, desliga e liga no meio da sessão (${audience}): a rota não depende da rede, a sessão segue em RUNNING sem refazer o app, e o app reaberto sem o link passa`, async t => {
    let vpn = 'off';
    const added = [];
    const iphone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
    const platform = audience === 'android-adb-reverse' ? 'android' : 'ios';
    const { coordinator, begin, built } = await testingOnPhone(t, platform, {
      deviceExtra: platform === 'ios' ? { ensureTarget: async () => iphone, listTargets: async () => [iphone] } : {},
      extra: { networkPollMs: 20, hostResolves: async () => true,
        deviceHost: async ({ usb, reverse } = {}) => usb ? { kind: 'adb-reverse', host: '127.0.0.1', bind: '127.0.0.1' } : await reverse?.() ? IOS_REVERSE : lanWith(vpn),
        openIosReverse: async () => ({ add: async port => { added.push(port); return async () => {}; }, close: async () => {} }) },
    });
    const started = await begin('main', `vpn-${platform}`);
    assert.match(built[0].server.url, /^http:\/\/127\.0\.0\.1:/, 'o app aponta para o 127.0.0.1 do próprio aparelho');
    if (platform === 'ios') assert.ok(added.includes(Number(new URL(built[0].server.url).port)), 'a porta da rota foi aberta no túnel do iPhone');
    for (const phase of vpnPhases) {
      vpn = phase;
      await new Promise(resolve => setTimeout(resolve, 120));
      assert.equal(coordinator.get(`vpn-${platform}`).state, 'RUNNING', `VPN ${phase}: a sessão segue`);
      assert.equal(built.length, 1, `VPN ${phase}: nada a refazer no app`);
      assert.notEqual(await routeStatus(built[0].server.url), 403, `VPN ${phase}: o app reaberto (WebView restaurada, sem o link) não é recusado`);
    }
    await started.stop();
    await coordinator.stopAll();
  });
}

for (const [what, breakIt, extra] of [
  ['a VPN liga no meio da sessão e tira toda a rede local', state => { state.lan = false; }, {}],
  ['o iPhone está em outra rede, ou o Wi-Fi isola os aparelhos', () => {}, { deviceReachMs: 30, firstScreenMs: 10 }],
]) {
  test(`${what}: o app muda sozinho para o túnel do iPhone e fica nele, sem erro`, async t => {
    const state = { lan: true };
    let opened = 0;
    const iphone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
    const { coordinator, begin, built } = await testingOnPhone(t, 'ios', {
      deviceExtra: { ensureTarget: async () => iphone, listTargets: async () => [iphone] },
      extra: { networkPollMs: 10, networkRecheckMs: 20, hostResolves: async () => true, ...extra,
        deviceHost: async ({ reverse } = {}) => state.lan ? lanWith('off') : await reverse?.() ? IOS_REVERSE : { kind: 'none', host: null, bind: '::' },
        openIosReverse: async () => { opened += 1; return { add: async () => async () => {}, close: async () => {} }; } },
    });
    const started = await begin('main', 'para-o-tunel');
    assert.match(built[0].server.url, /^http:\/\/192\.168\.0\.10:/);
    breakIt(state);
    await until(() => built.length === 2, 'o app foi preparado para o túnel');
    assert.match(built[1].server.url, /^http:\/\/127\.0\.0\.1:/);
    state.lan = true;
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(built.length, 2, 'a rede que volta não refaz o app: o túnel não depende dela');
    assert.equal(opened, 1);
    assert.equal(coordinator.get('para-o-tunel').state, 'RUNNING');
    await started.stop();
    await coordinator.stopAll();
  });
}

test('VPN liga, desliga e liga no meio da sessão (iPhone físico pela rede local, sem o agente): a rota, a ponte do projeto ligado e o app são refeitos sozinhos e a sessão segue em RUNNING', async t => {
  let vpn = 'off';
  const seen = [];
  const iphone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
  const { context, built } = await testingOnPhone(t, 'ios', { seen,
    deviceExtra: { ensureTarget: async () => iphone, listTargets: async () => [iphone] },
    extra: { networkPollMs: 20, networkRecheckMs: 40, hostResolves: async () => true, deviceHost: async ({ reverse } = {}) => await reverse?.() ? IOS_REVERSE : lanWith(vpn),
      openIosReverse: async () => { throw new RunnerError('WDA_NO_SIGNING_TEAM', { reason: 'sem time de assinatura' }); } },
  });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  const direct = 'http://127.0.0.1:4455/remoteEntry.js';
  const startLinked = async linkedIntent => { const { sessionId } = await runningSession(context.root, provider.repositoryId, direct, 'RUNNING', linkedIntent); return { id: sessionId, ready: Promise.resolve({ id: sessionId, remoteUrl: direct }) }; };
  const linked = { ...intent, platform: 'ios', device: iphone.id, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const digest = computeSessionPlanDigest(linked, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, startLinked, firstScreenMs: 50, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(linked, { planDigest: digest, id: 'vpn-lan' });
  const notes = async () => (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'vpn-lan'), sessionId: 'vpn-lan', reader: true }).query({ channel: 'runner' })).map(event => event.code);
  assert.ok((await notes()).includes('IOS_REVERSE_UNAVAILABLE'), 'o log diz por que o túnel não abriu');
  assert.match(built[0].server.url, /^http:\/\/192\.168\.0\.10:/);
  assert.match(seen.at(-1).FIRST_URL, /^http:\/\/192\.168\.0\.10:\d+\/remoteEntry\.js$/);
  const adjusted = async () => (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'vpn-lan'), sessionId: 'vpn-lan', reader: true }).query({ channel: 'runner' }))
    .filter(event => event.message === 'O app já usa o novo endereço do computador.').length;
  for (const [index, phase] of vpnPhases.entries()) {
    vpn = phase;
    for (let tries = 0; tries < 400 && await adjusted() < index + 1; tries++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(await adjusted(), index + 1, `VPN ${phase}: o Runner ajustou o app e disse que terminou`);
    const host = phase === 'on' ? '2804-14d-5c20-5e88-1-2-3-4.sslip.io' : '192.168.0.10';
    // Voltando a um endereço que já teve, o app daquele endereço é reaproveitado, sem compilar de novo.
    assert.ok(built.some(config => new URL(config.server.url).hostname === host), `VPN ${phase}: há um app preparado para ${host}`);
    assert.equal(coordinator.get('vpn-lan').state, 'RUNNING', `VPN ${phase}: a sessão segue`);
    assert.equal(new URL(seen.at(-1).FIRST_URL).hostname, host, `VPN ${phase}: a ponte do projeto ligado foi refeita no endereço novo`);
  }
  assert.equal(built.length, 2, 'só o endereço novo compila; voltar ao antigo reaproveita');
  assert.ok((await notes()).includes('NETWORK_CHANGED'), 'o log diz o que mudou e o que o Runner fez');
  await started.stop();
});

test('VPN liga, desliga e liga no meio da sessão (iPhone físico pela rede local, app empacotado só observado): o observador volta no endereço novo, o app é refeito e a sessão segue em RUNNING', async t => {
  let vpn = 'off';
  const reported = [];
  const iphone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
  const context = await nativeLive(t, {
    contract: { environments: { dsv: { ios: { scripts: ['start'] } } } }, files: shells.ios.files,
    nativeBuilder: async ({ work, beforeCompile }) => {
      const publicDir = path.join(work, 'ios/App/App/public');
      await mkdir(publicDir, { recursive: true });
      await writeFile(path.join(publicDir, 'index.html'), '<!doctype html><html><head><title>x</title></head><body></body></html>');
      await writeFile(path.join(work, 'ios/App/App/capacitor.config.json'), '{"appId":"br.com.exemplo.app"}');
      await beforeCompile();
      reported.push(/post\('(http:\/\/[^']+)'/.exec(await readFile(path.join(publicDir, '__runner-observe.js'), 'utf8'))?.[1]);
      return {};
    },
    artifactCollector: async ({ sessionId }) => ({ file: `/fixture/${sessionId}-${reported.length}.app`, kind: 'app', sha256: String(reported.length).repeat(64).slice(0, 64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => iphone, listTargets: async () => [iphone], installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
    networkPollMs: 20, networkRecheckMs: 40, hostResolves: async () => true, deviceHost: async ({ reverse } = {}) => await reverse?.() ? IOS_REVERSE : lanWith(vpn),
    openIosReverse: async () => { throw new RunnerError('WDA_NO_SIGNING_TEAM', { reason: 'sem time de assinatura' }); },
  });
  const branch = { ...intent, platform: 'ios', device: iphone.id };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'vpn-observed' });
  assert.equal(new URL(reported[0]).hostname, '192.168.0.10');
  const adjusted = async () => (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'vpn-observed'), sessionId: 'vpn-observed', reader: true }).query({ channel: 'runner' }))
    .filter(event => event.message === 'O app já usa o novo endereço do computador.').length;
  for (const [index, phase] of vpnPhases.entries()) {
    vpn = phase;
    for (let tries = 0; tries < 400 && await adjusted() < index + 1; tries++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(await adjusted(), index + 1, `VPN ${phase}: o Runner ajustou o app e disse que terminou`);
    assert.equal(coordinator.get('vpn-observed').state, 'RUNNING', `VPN ${phase}: a sessão segue`);
    const host = phase === 'on' ? '2804-14d-5c20-5e88-1-2-3-4.sslip.io' : '192.168.0.10';
    const current = reported.findLast(url => new URL(url).hostname === host);
    assert.ok(current, `VPN ${phase}: há um app com o observador em ${host}`);
    // O app relata pelo observador refeito (no teste a rota escuta no 127.0.0.1), com a mesma porta e o mesmo token.
    const { port, pathname } = new URL(current);
    assert.equal((await fetch(`http://127.0.0.1:${port}${pathname}`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ events: [{ kind: 'console', level: 'log', text: phase }] }) })).status, 204);
  }
  await started.stop();
});

const installPlatforms = {
  android: { artifact: { file: '/fixture/app.apk', kind: 'apk' }, package: { kind: 'apk', appId: 'br.com.exemplo.app', abis: [], minSdk: 24 }, facts: { platform: 'android', abis: ['x86_64'], sdk: 34 }, device: { id: 'emulator-5554', name: 'Emulador' }, os: 'Android 14' },
  ios: { artifact: { file: '/fixture/App.app', kind: 'app' }, package: { kind: 'app', appId: 'br.com.exemplo.app', simulatorBuild: true }, facts: { platform: 'ios', physical: false, osVersion: '26.0' }, device: { id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 17' }, os: 'iOS 26.0' },
};
const installContract = { environments: { dsv: { web: { scripts: ['start'] }, android: { scripts: ['start'] }, ios: { scripts: ['start'] } } } };
const installContext = (t, platform, devices) => {
  const { artifact, package: app, facts, device, os } = installPlatforms[platform];
  return nativeLive(t, { contract: installContract, nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ ...artifact, sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }), packageReader: async () => app,
    devices: { ensureTarget: async () => device, listTargets: async () => [device], reversePort: async () => async () => {}, deviceFacts: async () => facts, osVersion: async () => os, ...devices } });
};
const installCoordinator = (context, platform) => {
  const branch = { ...intent, platform };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  return { branch, digest, coordinator: createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) }) };
};

for (const platform of Object.keys(installPlatforms)) {
  test(`Instalar uma Branch ${platform} sem aparelho: erro claro e nada instalado`, async t => {
    const { coordinator, branch, digest } = installCoordinator(await installContext(t, platform, { listTargets: async () => [] }), platform);
    t.after(() => coordinator.stopAll());
    await assert.rejects(coordinator.installBranch(branch, { planDigest: digest, id: `install-none-${platform}` }), { code: 'INSTALL_NO_DEVICE' });
  });
  for (const [name, failure, warning] of [['o app abre e fecha', 'APP_CRASHED', 'INSTALL_OPENED_AND_CLOSED'], ['o app não abre', 'APP_LAUNCH_FAILED', 'INSTALL_NOT_OPENED'], ['o aparelho está bloqueado', 'IOS_DEVICE_LOCKED', 'INSTALL_NOT_OPENED']]) {
    test(`Instalar uma Branch ${platform}: ${name} depois de instalar não reprova a instalação, que avisa`, async t => {
      const phases = [];
      const { coordinator, branch, digest } = installCoordinator(await installContext(t, platform, { installApp: async () => {}, launchApp: async () => { throw new RunnerError(failure); } }), platform);
      t.after(() => coordinator.stopAll());
      const done = await coordinator.installBranch(branch, { planDigest: digest, id: `install-warns-${platform}`, onPhase: ({ code }) => phases.push(code) });
      assert.equal(done.state, 'STOPPED');
      assert.equal(done.installed.warning, warning);
      assert.equal(done.installed.appId, 'br.com.exemplo.app');
      assert.ok(phases.indexOf('PHASE_BUILD') < phases.indexOf('PHASE_INSTALL') && phases.indexOf('PHASE_INSTALL') < phases.indexOf('PHASE_VALIDATE'), phases.join());
    });
  }
  test(`Instalar uma Branch ${platform}: abrir o app recebe o cancelamento e o aviso de aparelho bloqueado`, async t => {
    let options;
    const { coordinator, branch, digest } = installCoordinator(await installContext(t, platform, { installApp: async () => {}, launchApp: async (...args) => { options = args[3]; } }), platform);
    t.after(() => coordinator.stopAll());
    await coordinator.installBranch(branch, { planDigest: digest, id: `install-locked-${platform}` });
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(typeof options.onLocked, 'function');
  });
  test(`Instalar uma Branch ${platform}: cancelar ao abrir o app, já instalado, devolve instalado e não aberto`, { timeout: 60000 }, async t => {
    const controller = new AbortController();
    const { coordinator, branch, digest } = installCoordinator(await installContext(t, platform, { installApp: async () => {}, launchApp: async (...args) => {
      controller.abort();
      args[3].signal.throwIfAborted();
    } }), platform);
    t.after(() => coordinator.stopAll());
    const done = await coordinator.installBranch(branch, { planDigest: digest, id: `install-cancel-open-${platform}`, signal: controller.signal });
    assert.equal(done.installed.warning, 'INSTALL_OPEN_CANCELLED');
    assert.equal(done.installed.appId, 'br.com.exemplo.app');
  });
  test(`Instalar uma Branch ${platform}: falha ao limpar depois de instalar vira aviso, não reprova a instalação`, { skip: process.platform !== 'darwin', timeout: 60000 }, async t => {
    let context, locked;
    context = await installContext(t, platform, { installApp: async () => {}, launchApp: async () => {
      locked = path.join(context.root, 'sessions', 'install-cleanup', 'workspace', 'preso.txt');
      await writeFile(locked, 'x');
      execFileSync('chflags', ['uchg', locked]);
    } });
    const { coordinator, branch, digest } = installCoordinator(context, platform);
    t.after(() => coordinator.stopAll());
    try {
      const done = await coordinator.installBranch(branch, { planDigest: digest, id: 'install-cleanup' });
      assert.equal(done.installed.cleanupFailed, true);
      assert.equal(done.installed.warning, undefined);
      assert.equal(done.installed.appId, 'br.com.exemplo.app');
      assert.equal(done.state, 'STOP_FAILED');
    } finally { if (locked) execFileSync('chflags', ['nouchg', locked]); }
    assert.equal((await coordinator.stop('install-cleanup')).state, 'STOPPED');
  });
  test(`Instalar uma Branch ${platform}: falha ao limpar aparece mesmo quando o app já tinha avisado que fechou`, { skip: process.platform !== 'darwin', timeout: 60000 }, async t => {
    let context, locked;
    context = await installContext(t, platform, { installApp: async () => {}, launchApp: async () => {
      locked = path.join(context.root, 'sessions', 'install-cleanup-warned', 'workspace', 'preso.txt');
      await writeFile(locked, 'x');
      execFileSync('chflags', ['uchg', locked]);
      throw new RunnerError('APP_CRASHED');
    } });
    const { coordinator, branch, digest } = installCoordinator(context, platform);
    t.after(() => coordinator.stopAll());
    try {
      const done = await coordinator.installBranch(branch, { planDigest: digest, id: 'install-cleanup-warned' });
      assert.equal(done.installed.cleanupFailed, true);
      assert.equal(done.installed.warning, 'INSTALL_OPENED_AND_CLOSED');
    } finally { if (locked) execFileSync('chflags', ['nouchg', locked]); }
    assert.equal((await coordinator.stop('install-cleanup-warned')).state, 'STOPPED');
  });
}

test('Instalar uma Branch: cancelar durante o build para a sessão e limpa o workspace', async t => {
  const controller = new AbortController();
  const context = await installContext(t, 'android');
  const { branch, digest } = installCoordinator(context, 'android');
  const cancelling = createSessionCoordinator({ ...context.dependencies, nativeBuilder: async ({ signal }) => { controller.abort(); signal.throwIfAborted(); return {}; }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => cancelling.stopAll());
  await assert.rejects(cancelling.installBranch(branch, { planDigest: digest, id: 'install-cancel', signal: controller.signal }));
  assert.equal(cancelling.get('install-cancel').state, 'STOPPED');
  await absent(path.join(context.root, 'sessions/install-cancel/workspace'));
});

test('Instalar uma Branch que não serve ao aparelho recusa antes de instalar', async t => {
  let installed = false;
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    packageReader: async () => ({ kind: 'apk', appId: 'br.com.exemplo.app', abis: ['arm64-v8a'], minSdk: 24 }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      deviceFacts: async () => ({ platform: 'android', abis: ['x86_64'], sdk: 34 }), installApp: async () => { installed = true; }, launchApp: async () => ({ pid: 1 }) },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  await assert.rejects(coordinator.installBranch(branch, { planDigest: digest, id: 'install-arch' }), { code: 'INSTALL_ARCH_INCOMPATIBLE' });
  assert.equal(installed, false);
});

const reopenable = (t, platform, device, extra = {}, port = 4303) => nativeLive(t, {
  contract: { environments: { dsv: { web: { scripts: ['start'] }, [platform]: { scripts: ['start'] } } } },
  reservePort: async () => ({ port, host: '127.0.0.1', release: async () => {} }),
  nativeBuilder: async () => ({}),
  devices: { ensureTarget: async () => device, listTargets: async () => [device], reversePort: async () => async () => {}, emulatorHasWindow: async () => false, simulatorBooted: async () => true,
    installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN', ...extra },
  artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
});
const startReopenable = async (t, context, platform, id, options = {}) => {
  const live = { ...intent, platform, sourceMode: 'local' };
  delete live.ref;
  const digest = computeSessionPlanDigest(live, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, ...options, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  await coordinator.start(live, { planDigest: digest, id });
  return coordinator;
};

test('Abrir fora do Runner no emulador: só reinicia depois do sim, com janela e o app instalado de novo, e dois cliques viram um só', async t => {
  const installs = [], reopened = [];
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    installAndLaunch: async (platform, device) => { installs.push(device); return { pid: 1 }; },
    reopenEmulatorWithWindow: async serial => { reopened.push(serial); await new Promise(resolve => setTimeout(resolve, 30)); return { id: 'emulator-5556', name: 'Emulador' }; } }, 4303);
  const coordinator = await startReopenable(t, context, 'android', 'open-outside-android');
  assert.deepEqual(installs, ['emulator-5554']);
  await assert.rejects(coordinator.openDeviceOutside('open-outside-android'), { code: 'DEVICE_RESTART_REQUIRED' });
  assert.deepEqual(reopened, [], 'sem o sim nada reinicia');
  const [one, two] = await Promise.all([coordinator.openDeviceOutside('open-outside-android', { restart: true }), coordinator.openDeviceOutside('open-outside-android', { restart: true })]);
  assert.deepEqual([one, two], [{ opened: true, restarted: true }, { opened: true, restarted: true }]);
  assert.deepEqual(reopened, ['emulator-5554'], 'um reinício só');
  assert.deepEqual(installs, ['emulator-5554', 'emulator-5556'], 'o app é instalado de novo no emulador que voltou');
  assert.equal(coordinator.get('open-outside-android').device.id, 'emulator-5556');
  assert.equal(coordinator.get('open-outside-android').state, 'RUNNING');
  const events = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', 'open-outside-android'), sessionId: 'open-outside-android', reader: true }).query({ channel: 'runner' });
  assert.deepEqual(events.filter(event => event.code === 'DEVICE_REOPEN').map(event => event.message), ['Reiniciando o emulador com janela; o app é instalado de novo.', 'O emulador abriu com janela e o app voltou.']);
  await coordinator.stopAll();
});

test('Abrir fora do Runner: emulador que já tem janela não reinicia nem pergunta', async t => {
  const reopened = [];
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, { emulatorHasWindow: async () => true, reopenEmulatorWithWindow: async serial => { reopened.push(serial); return { id: serial, name: 'Emulador' }; } }, 4307);
  const coordinator = await startReopenable(t, context, 'android', 'open-outside-already');
  assert.deepEqual(await coordinator.openDeviceOutside('open-outside-already'), { opened: true, alreadyOpen: true });
  assert.deepEqual(reopened, []);
  await coordinator.stopAll();
});

test('Abrir fora do Runner: reinício que falha volta com a causa e a sessão pode tentar de novo', async t => {
  let attempts = 0;
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    reopenEmulatorWithWindow: async () => { if (++attempts === 1) throw new RunnerError('DEVICE_BOOT_FAILED'); return { id: 'emulator-5554', name: 'Emulador' }; } }, 4304);
  const coordinator = await startReopenable(t, context, 'android', 'open-outside-retry');
  await assert.rejects(coordinator.openDeviceOutside('open-outside-retry', { restart: true }), { code: 'DEVICE_BOOT_FAILED' });
  assert.deepEqual(await coordinator.openDeviceOutside('open-outside-retry', { restart: true }), { opened: true, restarted: true });
  assert.equal(attempts, 2);
  await coordinator.stopAll();
});

test('Abrir fora do Runner: sessão que não está rodando é recusada', async t => {
  const coordinator = createSessionCoordinator({ ...(await setup(t)).dependencies });
  await assert.rejects(coordinator.openDeviceOutside('nao-existe', { restart: true }), { code: 'SESSION_NOT_LIVE' });
});

test('Abrir fora do Runner no Simulador: abre o aparelho da sessão sem reiniciar nada; o iPhone físico recusa', async t => {
  const opened = [], installs = [];
  const simulator = { id: 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 17 Pro' };
  const context = await reopenable(t, 'ios', simulator, { installAndLaunch: async (platform, device) => { installs.push(device); return { pid: 1 }; }, openSimulatorWindow: async udid => { opened.push(udid); } }, 4305);
  const coordinator = await startReopenable(t, context, 'ios', 'open-outside-ios');
  assert.deepEqual(await coordinator.openDeviceOutside('open-outside-ios'), { opened: true });
  assert.deepEqual(opened, [simulator.id]);
  assert.deepEqual(installs, [simulator.id], 'o Simulador não reinstala nada');
  await coordinator.stopAll();
  const physical = { id: 'iphone:00008110-001A2B3C4D5E6F78', name: 'iPhone da pessoa', physical: true };
  const phone = await reopenable(t, 'ios', physical, { openSimulatorWindow: async udid => { opened.push(udid); } }, 4306);
  const live = await startReopenable(t, phone, 'ios', 'open-outside-phone');
  await assert.rejects(live.openDeviceOutside('open-outside-phone', { restart: true }), { code: 'DEVICE_OPEN_UNSUPPORTED' });
  assert.deepEqual(opened, [simulator.id]);
  await live.stopAll();
});

test('Fechar a janela do emulador: só reinicia depois do sim, sem janela e com o app aberto de novo; sem janela nada reinicia', async t => {
  const installs = [], restarted = [];
  let window = true;
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    emulatorHasWindow: async () => window, emulatorAttached: async () => true,
    installAndLaunch: async (platform, device) => { installs.push(device); return { pid: 1 }; },
    restartEmulator: async (serial, options) => { restarted.push([serial, options.window]); window = false; await new Promise(resolve => setTimeout(resolve, 30)); return { id: 'emulator-5556', name: 'Emulador' }; } }, 4311);
  const coordinator = await startReopenable(t, context, 'android', 'close-outside-android');
  assert.deepEqual(await coordinator.deviceWindow('close-outside-android'), { outside: true, closeOutside: true, openOutside: false, restart: false });
  await assert.rejects(coordinator.closeDeviceOutside('close-outside-android'), { code: 'DEVICE_CLOSE_RESTART_REQUIRED' });
  assert.deepEqual(restarted, [], 'sem o sim nada reinicia');
  const [one, two] = await Promise.all([coordinator.closeDeviceOutside('close-outside-android', { restart: true }), coordinator.closeDeviceOutside('close-outside-android', { restart: true })]);
  assert.deepEqual([one, two], [{ closed: true, restarted: true }, { closed: true, restarted: true }]);
  assert.deepEqual(restarted, [['emulator-5554', false]], 'um reinício só, sem janela');
  assert.deepEqual(installs, ['emulator-5554', 'emulator-5556']);
  assert.equal(coordinator.get('close-outside-android').state, 'RUNNING');
  assert.deepEqual(await coordinator.closeDeviceOutside('close-outside-android'), { closed: true, alreadyClosed: true });
  assert.deepEqual(await coordinator.deviceWindow('close-outside-android'), { outside: false, closeOutside: false, openOutside: true, restart: false });
  await coordinator.stopAll();
});

test('Fechar a janela do Simulador: só o app Simulator fecha, nada reinstala; o iPhone físico recusa', async t => {
  const closed = [], installs = [];
  let open = true;
  const simulator = { id: 'BBBBBBBB-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 17 Pro' };
  const context = await reopenable(t, 'ios', simulator, { simulatorWindowOpen: async () => open, closeSimulatorWindow: async () => { closed.push('quit'); open = false; },
    installAndLaunch: async (platform, device) => { installs.push(device); return { pid: 1 }; } }, 4312);
  const coordinator = await startReopenable(t, context, 'ios', 'close-outside-ios');
  assert.deepEqual(await coordinator.deviceWindow('close-outside-ios'), { outside: true, closeOutside: true, openOutside: false, restart: false });
  assert.deepEqual(await coordinator.closeDeviceOutside('close-outside-ios'), { closed: true });
  assert.deepEqual(closed, ['quit']);
  assert.deepEqual(installs, [simulator.id]);
  assert.equal(coordinator.get('close-outside-ios').state, 'RUNNING');
  assert.deepEqual(await coordinator.deviceWindow('close-outside-ios'), { outside: false, closeOutside: false, openOutside: true, restart: false });
  await coordinator.stopAll();
  const physical = { id: 'iphone:00008110-001A2B3C4D5E6F78', name: 'iPhone da pessoa', physical: true };
  const phone = await reopenable(t, 'ios', physical, { closeSimulatorWindow: async () => closed.push('phone') }, 4313);
  const live = await startReopenable(t, phone, 'ios', 'close-outside-phone');
  await assert.rejects(live.closeDeviceOutside('close-outside-phone'), { code: 'DEVICE_OPEN_UNSUPPORTED' });
  assert.deepEqual(await live.deviceWindow('close-outside-phone'), { outside: false, closeOutside: false, openOutside: false, restart: false });
  assert.deepEqual(closed, ['quit']);
  await live.stopAll();
});

test('Ligar o emulador de novo depois do X: o emulador perdido sobe sem janela e o app abre; ligado ainda, nada reinicia', async t => {
  const installs = [], restarted = [];
  let attached = false;
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    emulatorAttached: async () => attached, emulatorHasWindow: async () => false, deviceIdentity: async () => 'avd:Pixel_8',
    installAndLaunch: async (platform, device) => { installs.push(device); return { pid: 1 }; },
    restartEmulator: async (serial, options) => { restarted.push([serial, options.avd, options.window]); attached = true; return { id: 'emulator-5554', name: 'Emulador' }; } }, 4314);
  const coordinator = await startReopenable(t, context, 'android', 'revive-android');
  assert.deepEqual(await coordinator.deviceWindow('revive-android'), { outside: false, closeOutside: false, openOutside: false, restart: true });
  assert.deepEqual(await coordinator.restartDevice('revive-android'), { restarted: true });
  assert.deepEqual(restarted, [['emulator-5554', 'avd:Pixel_8', false]]);
  assert.deepEqual(installs, ['emulator-5554', 'emulator-5554']);
  assert.deepEqual(await coordinator.restartDevice('revive-android'), { restarted: false, running: true });
  assert.equal(restarted.length, 1);
  await coordinator.stopAll();
});

test('Começar do zero: o app da sessão é instalado de novo e aberto, igual no Android, no Simulador e no iPhone, e a marca de build vale de novo', async t => {
  for (const [platform, device, port] of [['android', { id: 'emulator-5554', name: 'Emulador' }, 4315], ['ios', { id: 'CCCCCCCC-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 17 Pro' }, 4316], ['ios', { id: 'iphone:00008110-001A2B3C4D5E6F78', name: 'iPhone da pessoa', physical: true }, 4317]]) {
    const installs = [], launches = [];
    let present = false;
    const context = await reopenable(t, platform, device, { appInstalled: async () => present,
      installAndLaunch: async (kind, id) => { installs.push(id); present = true; return { pid: 1 }; }, launchApp: async (kind, id) => { launches.push(id); return { pid: 1 }; } }, port);
    const coordinator = await startReopenable(t, context, platform, `start-over-${port}`);
    await coordinator.startOver(`start-over-${port}`);
    assert.deepEqual(installs, [device.id, device.id], `${device.id}: instalou de novo, não só abriu`);
    assert.deepEqual(launches, []);
    assert.equal(coordinator.get(`start-over-${port}`).state, 'RUNNING');
    await coordinator.stopAll();
  }
});

test('Ligar o aparelho de novo, Trazer de volta e Começar do zero terminam como a volta do aparelho: o núcleo avisa para o controle e a imagem recomeçarem', async t => {
  const back = [];
  let attached = false, window = true;
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    emulatorAttached: async () => attached, emulatorHasWindow: async () => window, deviceIdentity: async () => 'avd:Pixel_8',
    restartEmulator: async () => { attached = true; window = false; return { id: 'emulator-5554', name: 'Emulador' }; } }, 4318);
  const coordinator = await startReopenable(t, context, 'android', 'returns-all', { onDeviceBack: id => { back.push(id); } });
  assert.deepEqual(back, []);
  await coordinator.restartDevice('returns-all');
  assert.deepEqual(back, ['returns-all'], 'ligar de novo');
  window = true;
  await coordinator.closeDeviceOutside('returns-all', { restart: true });
  assert.deepEqual(back, ['returns-all', 'returns-all'], 'trazer de volta');
  await coordinator.startOver('returns-all');
  assert.deepEqual(back, ['returns-all', 'returns-all', 'returns-all'], 'começar do zero');
  await coordinator.stopAll();
});

test('Começar do zero e ligar de novo refazem a rota USB para o aparelho como ele está agora', async t => {
  const reversed = [], back = [];
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'R58M12345AB', name: 'Celular' }), listTargets: async () => [{ id: 'R58M12345AB', name: 'Celular' }], reversePort: async (id, port) => { reversed.push(`${id}:${port}`); return async () => {}; },
      installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, onDeviceBack: id => { back.push(id); }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'usb-over' });
  const before = reversed.length;
  assert.ok(before > 0, 'a sessão com cabo abriu rota');
  await coordinator.startOver('usb-over');
  assert.deepEqual(back, ['usb-over']);
  assert.ok(reversed.length > before, 'a rota USB volta com o começo do zero');
  assert.ok(reversed.slice(before).every(entry => entry.startsWith('R58M12345AB:')));
  await started.stop();
});

test('Começar do zero não deixa o aviso "app fechado" aparecer enquanto o app sai e volta, e não roda junto com o religar do emulador', async t => {
  let installing = 0, concurrent = 0, peak = 0;
  const context = await reopenable(t, 'android', { id: 'emulator-5554', name: 'Emulador' }, {
    emulatorAttached: async () => true, emulatorHasWindow: async () => true,
    appStatus: async () => (installing ? 'CLOSED' : 'OPEN'),
    installAndLaunch: async () => { installing++; concurrent++; peak = Math.max(peak, concurrent); await new Promise(resolve => setTimeout(resolve, 60)); concurrent--; installing--; return { pid: 1 }; },
    restartEmulator: async () => ({ id: 'emulator-5554', name: 'Emulador' }) }, 4319);
  const coordinator = await startReopenable(t, context, 'android', 'over-quiet', { appMonitorMs: 5 });
  const both = [coordinator.startOver('over-quiet'), coordinator.closeDeviceOutside('over-quiet', { restart: true })];
  await Promise.all(both);
  assert.equal(peak, 1, 'uma instalação por vez');
  assert.equal((await runnerEvents(context, 'over-quiet')).some(event => event.code === 'APP_CLOSED_ON_DEVICE'), false, 'o app saiu de propósito: nenhum aviso de app fechado');
  assert.equal(coordinator.get('over-quiet').appStatus, 'OPEN');
  await coordinator.stopAll();
});

test('Começar do zero: app de loja que a pessoa não deixa apagar volta com kept, e o Simulador desligado liga de novo como o emulador', async t => {
  const asked = [];
  const device = { id: 'DDDDDDDD-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'iPhone 17 Pro' };
  let booted = true;
  const context = await reopenable(t, 'ios', device, { simulatorBooted: async () => booted, simulatorWindowOpen: async () => false,
    installAndLaunch: async () => ({ pid: 1, kept: 'store' }),
    ensureTarget: async (platform, id) => { asked.push(id); booted = true; return device; } }, 4320);
  const coordinator = await startReopenable(t, context, 'ios', 'over-kept');
  assert.deepEqual(await coordinator.startOver('over-kept'), { started: true, kept: 'store' });
  assert.deepEqual(await coordinator.restartDevice('over-kept'), { restarted: false, running: true }, 'ligado ainda: nada reinicia');
  asked.length = 0; booted = false;
  assert.deepEqual(await coordinator.deviceWindow('over-kept'), { outside: false, closeOutside: false, openOutside: false, restart: true });
  assert.deepEqual(await coordinator.restartDevice('over-kept'), { restarted: true });
  assert.deepEqual(asked, [device.id], 'liga o mesmo Simulador');
  await coordinator.stopAll();
});

const HOST = 'aaaaaaaa-0000-4000-8000-000000000001', OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';

// Link switch: the host's server restarts in the same session, with the link's variable present (the provider's own code) or absent (the published address).
const switchSetup = async (t, extra = {}) => {
  const seen = [], stops = [];
  let gate = null, failNext = null, startError = null;
  const context = await setup(t, {
    contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }, { name: 'remote:second', variable: 'SECOND_URL' }] },
    reservePort: async preferred => ({ port: preferred ?? 4201, host: '127.0.0.1', release: async () => {} }),
    adapter: async ({ env, port, portReservation }) => {
      if (gate) await gate;
      if (failNext) { const error = failNext; failNext = null; throw error; }
      seen.push({ ...env, port });
      await portReservation.release();
      let complete;
      const completed = new Promise(resolve => { complete = resolve; });
      return { port, serverUrl: `http://127.0.0.1:${port}`, readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed, stop: async () => { stops.push(port); complete({ status: 'STOPPED' }); return { status: 'STOPPED' }; } };
    },
    ...extra,
  });
  const first = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' }, 4301);
  const second = await producerSession(context.root, 'second', { name: 'remote:second', path: '/remoteEntry.js' }, 4302);
  const launched = [];
  const startLinked = async linkedIntent => {
    launched.push(linkedIntent);
    if (startError) return { id: 'broken', ready: Promise.reject(startError) };
    const { sessionId, remoteUrl } = await runningSession(context.root, linkedIntent.repositoryId, `http://127.0.0.1:${4500 + launched.length}/remoteEntry.js`);
    return { id: sessionId, ready: Promise.resolve({ id: sessionId, remoteUrl }) };
  };
  const linked = { ...intent, links: [first, second].map(project => ({ repositoryId: project.repositoryId, sourceMode: 'local' })) };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  const started = await coordinator.start(linked, { planDigest: digest, id: HOST });
  return { context, coordinator, started, first, second, seen, stops, launched,
    hold: () => { let open; gate = new Promise(resolve => { open = () => { gate = null; resolve(); }; }); return open; }, failNext: error => { failNext = error; }, failProvider: error => { startError = error; },
    stopProvider: async project => {
      const file = path.join(context.root, 'sessions', project.sessionId, 'session.json');
      await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), state: 'STOPPED' }));
    },
    sourceOf: async project => (await stateOf(context.root, HOST)).links.find(link => link.repositoryId === project.repositoryId).source };
};

test('parar o projeto sabendo: o vínculo guarda "parado por você" e some quando a pessoa volta para o seu código', async t => {
  const it = await switchSetup(t);
  await assert.rejects(it.coordinator.relink(HOST, it.first.repositoryId, 'published', 'qualquer'), { code: 'ARGUMENT_INVALID' });
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published', 'stopped-by-you');
  const reasonOf = async project => (await stateOf(it.context.root, HOST)).links.find(link => link.repositoryId === project.repositoryId).fallbackReason;
  assert.equal(await reasonOf(it.first), 'stopped-by-you');
  assert.equal(await reasonOf(it.second), undefined);
  await it.coordinator.relink(HOST, it.first.repositoryId, 'local');
  assert.equal(await reasonOf(it.first), undefined);
  await it.coordinator.stopAll();
});

test('trocar a ligação: só o servidor do app reinicia, na mesma sessão e porta, sem a variável do publicado, e voltar traz o código do projeto de volta', async t => {
  const it = await switchSetup(t);
  assert.equal(it.seen.length, 1);
  assert.equal(it.seen[0].FIRST_URL, it.first.remoteUrl);
  assert.equal(await it.sourceOf(it.first), 'local');
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  assert.equal(it.seen.length, 2);
  assert.equal(it.seen[1].FIRST_URL, undefined, 'publicado: a variável some e o app usa o padrão do próprio código');
  assert.equal(it.seen[1].SECOND_URL, it.second.remoteUrl, 'a outra ligação segue como estava');
  assert.equal(it.seen[1].port, it.seen[0].port, 'mesma porta: nada a religar do lado de fora');
  assert.deepEqual(it.stops, [it.seen[0].port]);
  assert.equal(it.coordinator.get(HOST).state, 'RUNNING');
  assert.equal(await it.sourceOf(it.first), 'published');
  assert.equal(await it.sourceOf(it.second), 'local');
  assert.equal((await readSession(it.context.root, it.first.sessionId)).state.state, 'RUNNING', 'a sessão do projeto ligado continua rodando');
  assert.equal(it.launched.length, 0, 'publicado não inicia nem para o provedor');
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  assert.equal(it.seen.length, 2, 'pedir o mesmo estado de novo não reinicia nada');
  await it.coordinator.relink(HOST, it.first.repositoryId, 'local');
  assert.equal(it.seen.length, 3);
  assert.equal(it.seen[2].FIRST_URL, it.first.remoteUrl);
  assert.equal(await it.sourceOf(it.first), 'local');
  const messages = (await sessionLogStore({ sessionRoot: path.join(it.context.root, 'sessions', HOST), sessionId: HOST, reader: true }).query({ channel: 'runner' })).filter(event => event.code === 'PHASE_LINK_SWITCH').map(event => event.message);
  assert.equal(messages.length, 4, 'os logs seguem na mesma sessão: um aviso ao começar e outro ao terminar, a cada troca');
  await it.coordinator.stopAll();
});

test('trocar com o provedor parado: publicado não o inicia; voltar para o seu código o inicia uma vez', async t => {
  const it = await switchSetup(t);
  await it.stopProvider(it.first);
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  assert.equal(it.launched.length, 0);
  assert.equal(await it.sourceOf(it.first), 'published');
  await it.coordinator.relink(HOST, it.first.repositoryId, 'local');
  assert.equal(it.launched.length, 1);
  assert.equal(it.seen.at(-1).FIRST_URL, 'http://127.0.0.1:4501/remoteEntry.js');
  const link = (await stateOf(it.context.root, HOST)).links.find(item => item.repositoryId === it.first.repositoryId);
  assert.notEqual(link.sessionId, it.first.sessionId);
  assert.equal(link.startedHere, true);
  await it.coordinator.stopAll();
});

test('duas trocas ao mesmo tempo: uma operação só para o mesmo pedido; outro destino durante a troca é recusado', async t => {
  const it = await switchSetup(t);
  const release = it.hold();
  const one = it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  const twice = it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  await assert.rejects(it.coordinator.relink(HOST, it.first.repositoryId, 'local'), { code: 'LINK_SWITCH_BUSY' });
  release();
  await Promise.all([one, twice]);
  assert.equal(it.seen.length, 2, 'um reinício só');
  assert.equal(it.stops.length, 1);
  assert.equal(await it.sourceOf(it.first), 'published');
  await it.coordinator.stopAll();
});

test('erro ao reiniciar o servidor: a sessão mostra a causa e falha de vez, sem ficar presa em RUNNING nem em troca', async t => {
  const it = await switchSetup(t);
  it.failNext(new RunnerError('PORT_IN_USE', { port: 4201, conflict: 'ocupada' }));
  await assert.rejects(it.coordinator.relink(HOST, it.first.repositoryId, 'published'), { code: 'PORT_IN_USE' });
  const state = it.coordinator.get(HOST);
  assert.equal(state.state, 'FAILED');
  assert.equal(state.reason, 'LINK_SWITCH_FAILED');
  const errors = (await sessionLogStore({ sessionRoot: path.join(it.context.root, 'sessions', HOST), sessionId: HOST, reader: true }).query({ channel: 'runner' })).filter(event => event.severity === 'error').map(event => event.code);
  assert.ok(errors.includes('LINK_SWITCH_FAILED'));
  await assert.rejects(it.coordinator.relink(HOST, it.first.repositoryId, 'local'), { code: 'SESSION_NOT_FOUND' });
  await it.coordinator.stopAll();
});

test('provedor que não sobe ao voltar para o seu código: a sessão do app segue rodando como estava, publicada, e diz o motivo', async t => {
  const it = await switchSetup(t);
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  await it.stopProvider(it.first);
  it.failProvider(new RunnerError('PORT_IN_USE'));
  const count = it.seen.length;
  await assert.rejects(it.coordinator.relink(HOST, it.first.repositoryId, 'local'), { code: 'LINKED_PROVIDER_FAILED' });
  assert.equal(it.coordinator.get(HOST).state, 'RUNNING');
  assert.equal(it.seen.length, count, 'o servidor do app nem chegou a reiniciar');
  assert.equal(await it.sourceOf(it.first), 'published');
  await it.coordinator.stopAll();
});

test('provedor usado por dois apps: quem passou ao publicado deixa de usá-lo e o outro continua; parar junto só vale quando ninguém usa', async t => {
  const it = await switchSetup(t);
  const linked = { ...intent, links: [{ repositoryId: it.first.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(it.context, linked, { startLinked: async () => { throw new Error('um provedor rodando não se inicia de novo'); } });
  await coordinator.start(linked, { planDigest: digest, id: OTHER });
  const usedBy = async () => withLinkUsers(await listSessions(it.context.root)).find(session => session.id === it.first.sessionId).usedBy?.map(user => user.id).sort();
  assert.deepEqual(await usedBy(), [HOST, OTHER]);
  await assert.rejects(checkedAlsoStop(it.context.root, HOST, [it.first.sessionId]), { code: 'LINKED_PROVIDER_IN_USE' });
  await it.coordinator.relink(HOST, it.first.repositoryId, 'published');
  assert.deepEqual(await usedBy(), [OTHER]);
  await coordinator.relink(OTHER, it.first.repositoryId, 'published');
  assert.equal(await usedBy(), undefined);
  assert.equal(withLinkUsers(await listSessions(it.context.root)).find(session => session.id === it.first.sessionId).unused, true);
  await it.coordinator.stopAll();
  await coordinator.stopAll();
});

test('app nativo (Android e iPhone): trocar a ligação fecha e abre a ponte do aparelho, reinicia só o servidor e reabre o app, sem compilar nem instalar de novo', async t => {
  for (const [platform, id] of [['android', 'emulator-5554'], ['ios', 'AAAAAAAA-0000-0000-0000-000000000001']]) {
    const up = port => new Promise(resolve => createConnection({ port, host: '127.0.0.1' }).once('connect', function () { this.destroy(); resolve(true); }).once('error', () => resolve(false)));
    const device = { id, name: 'Aparelho', ...(platform === 'ios' ? { physical: false } : {}) };
    const seen = [], calls = [];
    let builds = 0, installs = 0;
    const context = await nativeLive(t, {
      contract: { environments: { dsv: { web: { scripts: ['start'] }, [platform]: { scripts: ['start'] } } }, requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] },
      reservePort: async preferred => ({ port: preferred ?? 4303, host: '127.0.0.1', release: async () => {} }),
      nativeBuilder: async () => { builds++; return {}; },
      devices: { ensureTarget: async () => device, listTargets: async () => [device], reversePort: async () => async () => {}, installAndLaunch: async () => { installs++; return { pid: 1 }; },
        launchApp: async () => { calls.push('launch'); }, terminateApp: async () => { calls.push('terminate'); }, screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, appStatus: async () => 'OPEN' },
      artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    });
    const base = context.dependencies.adapter;
    const first = await producerSession(context.root, `first-${platform}`, { name: 'remote:first', path: '/remoteEntry.js' }, platform === 'ios' ? 4311 : 4301);
    const bridge = (platform === 'ios' ? 14311 : 14301);
    const linked = { ...intent, platform, sourceMode: 'local', links: [{ repositoryId: first.repositoryId, sourceMode: 'local' }] };
    delete linked.ref;
    const { digest, coordinator } = linkedCoordinator(context, linked, { firstScreenMs: 50, adapter: async options => { seen.push({ ...options.env, port: options.port }); return base(options); } });
    await coordinator.start(linked, { planDigest: digest, id: `native-${platform}` });
    assert.equal(await up(bridge), true, `${platform}: ponte aberta`);
    assert.ok(seen[0].FIRST_URL.includes(String(bridge)));
    const builtBefore = builds, installedBefore = installs;
    await coordinator.relink(`native-${platform}`, first.repositoryId, 'published');
    assert.equal(await up(bridge), false, `${platform}: ponte fechada no publicado`);
    assert.equal(seen.at(-1).FIRST_URL, undefined);
    assert.equal(seen.at(-1).port, seen[0].port, 'o servidor volta na mesma porta: a rota do aparelho segue valendo');
    assert.deepEqual(calls, ['terminate', 'launch'], `${platform}: o app só reabre`);
    await coordinator.relink(`native-${platform}`, first.repositoryId, 'local');
    assert.equal(await up(bridge), true, `${platform}: ponte aberta de novo`);
    assert.ok(seen.at(-1).FIRST_URL.includes(String(bridge)));
    assert.deepEqual([builds, installs], [builtBefore, installedBefore], `${platform}: nada compilado nem instalado de novo`);
    assert.equal(coordinator.get(`native-${platform}`).state, 'RUNNING');
    await coordinator.stopAll();
    assert.equal(await up(bridge), false);
  }
});

for (const platform of ['android', 'ios']) {
  test(`Parar a sessão desliga o ${platform === 'android' ? 'emulador' : 'Simulador'} que o Runner ligou, só quando nenhuma outra sessão o usa, uma única vez`, async t => {
    const shut = [], device = installPlatforms[platform].device;
    const gate = Promise.withResolvers(), entered = Promise.withResolvers();
    let installs = 0, power = true;
    const context = await installContext(t, platform, {
      ensureTarget: async () => ({ ...device, ...(power ? { booted: true } : {}) }), shutdownTarget: async (...call) => { shut.push(call); },
      installApp: async () => { if (++installs === 1) { entered.resolve(); await gate.promise; } }, launchApp: async () => ({}) });
    const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async given => ({ ...context.plan(), planDigest: computeSessionPlanDigest(given, context.plan().evidence) }) });
    t.after(() => coordinator.stopAll());
    const [first, second] = [{ ...intent, platform }, { ...intent, platform, device: device.id }];
    const ask = (given, id) => coordinator.installBranch(given, { planDigest: computeSessionPlanDigest(given, context.plan().evidence), id });
    const running = ask(first, `share-a-${platform}`);
    await entered.promise;
    power = false;
    await ask(second, `share-b-${platform}`);
    assert.deepEqual(shut, [], 'a primeira sessão ainda usa o aparelho');
    gate.resolve();
    await running;
    await coordinator.stop(`share-a-${platform}`);
    assert.deepEqual(shut, [[platform, device.id]], 'desligou uma vez, quando a última sessão parou');
  });

  test(`Parar a sessão não desliga o aparelho que já estava ligado antes dela, nem um aparelho físico (${platform})`, async t => {
    const shut = [];
    const { coordinator, begin } = await testingOnPhone(t, platform, { deviceExtra: { shutdownTarget: async (...call) => { shut.push(call); } } });
    const started = await begin('main', 'device-own');
    await coordinator.stop(started.id);
    assert.deepEqual(shut, []);
  });
}

test('Sessão que falha ao preparar o aparelho não deixa o emulador ligado pelo Runner para trás', async t => {
  const shut = [];
  const context = await setup(t, {
    contract: { environments: { dsv: { web: { scripts: ['start'] }, android: { scripts: ['start'] } } } },
    installDependencies: async (workspace, node, registry) => ({ key: (await dependencyKey(workspace, node.version, registry)).key }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador', booted: true }), listTargets: async () => [], reversePort: async () => async () => {}, shutdownTarget: async (...call) => { shut.push(call); } },
    nativeBuilder: async () => { throw new RunnerError('NATIVE_BUILD_FAILED'); },
  });
  const native = { ...intent, platform: 'android', sourceMode: 'local' };
  delete native.ref;
  const digest = computeSessionPlanDigest(native, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  await assert.rejects(coordinator.start(native, { planDigest: digest, id: 'device-failed' }), { code: 'NATIVE_BUILD_FAILED' });
  assert.deepEqual(shut, [['android', 'emulator-5554']]);
});

const gate = () => { let open; const promise = new Promise(resolve => { open = resolve; }); return { promise, open }; };
const androidBuild = context => ({ file: path.join(context.root, 'app.apk'), kind: 'apk', sha256: hash('binario do app'), bytes: 14, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } });
const runnerEvents = (context, id) => sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', id), sessionId: id, reader: true }).query({ channel: 'runner' });

test('Live Reload: o aparelho liga junto com as dependências e o servidor compila junto com o app; instalar espera os dois, e cada fase leva o nome do que faz', async t => {
  const order = [];
  const deviceAsked = gate(), buildStarted = gate(), serverReleased = gate();
  const plans = [];
  let context;
  context = await nativeLive(t, {
    installDependencies: async (workspace, node, registry) => { order.push('dependencies'); await deviceAsked.promise; return { key: (await dependencyKey(workspace, node.version, registry)).key }; },
    adapter: async ({ port, portReservation }) => {
      order.push('server:start');
      await portReservation.release();
      await buildStarted.promise;
      await serverReleased.promise;
      order.push('server:ready');
      return { port, serverUrl: `http://127.0.0.1:${port}`, readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed: new Promise(() => {}), stop: async () => ({ status: 'STOPPED' }) };
    },
    nativeBuilder: async () => { order.push('build:start'); buildStarted.open(); setTimeout(serverReleased.open, 40); return {}; },
    artifactCollector: async () => androidBuild(context),
    prepareControl: () => order.push('control'),
    devices: { ensureTarget: async () => { order.push('device'); deviceAsked.open(); return { id: 'emulator-5554', name: 'Emulador' }; }, listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => { order.push('install'); return { pid: 1 }; }, screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
    planner: async () => { plans.push(1); return context.plan(); },
  });
  const { live, digest } = androidLive(context);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 20, planner: async given => { plans.push(given); return { ...context.plan(), planDigest: digest }; } });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(live, { planDigest: digest, id: 'concurrent' });
  const at = step => order.indexOf(step);
  assert.ok(at('control') >= 0 && at('control') < at('build:start'), 'o controle aquece com o aparelho, antes de compilar');
  assert.ok(at('build:start') < at('server:ready'), 'o build começa enquanto o servidor ainda compila');
  assert.ok(at('server:start') >= 0 && at('server:ready') < at('install'), 'instalar vem depois do servidor pronto');
  assert.equal(order.at(-1), 'install');
  assert.ok(order.includes('device') && order.includes('dependencies'));
  assert.equal(plans.length, 1, 'o plano é conferido uma vez; depois das variáveis a conferência sai do que o Start leu');
  const events = await runnerEvents(context, 'concurrent');
  const said = code => events.filter(event => event.code === code).map(event => event.message);
  assert.match(said('DEVICE_BOOT').at(-1), /^Emulador pronto em \d+:\d{2}\.$/);
  assert.match(said('SERVER_READY')[0], /^O servidor do app ficou pronto em \d+:\d{2}\.$/);
  assert.ok(said('PHASE_SERVER').includes('Aguardando o servidor do app ficar pronto.'), 'a espera do servidor depois do build tem o nome do que é');
  assert.ok(!said('PHASE_SERVER').some(message => message.startsWith('Executando')), 'o servidor ao lado do build não vira uma fase que leva o tempo do build');
  assert.ok(said('PHASE_TIMING').some(message => /^Preparando as variáveis do ambiente para os scripts do projeto levou/.test(message)));
  await started.stop();
});

test('Live Reload: o servidor do app já compila enquanto o emulador liga, e é encerrado se o emulador não ligar', { timeout: 60000 }, async t => {
  for (const boots of [true, false]) {
    const serverStarted = gate();
    let stopped = 0, context;
    context = await nativeLive(t, {
      adapter: async ({ port, portReservation }) => {
        await portReservation.release();
        serverStarted.open();
        return { port, serverUrl: `http://127.0.0.1:${port}`, readiness: 'HTTP_READY', appReady: 'UNVERIFIED', completed: new Promise(() => {}), stop: async () => { stopped++; return { status: 'STOPPED' }; } };
      },
      nativeBuilder: async () => ({}), artifactCollector: async () => androidBuild(context),
      devices: { ensureTarget: async () => { await serverStarted.promise; if (!boots) throw new RunnerError('EMULATOR_BOOT_FAILED'); return { id: 'emulator-5554', name: 'Emulador' }; }, listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
        installAndLaunch: async () => ({ pid: 1 }), screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
    });
    const { live, digest } = androidLive(context);
    const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 20, planner: async () => ({ ...context.plan(), planDigest: digest }) });
    t.after(() => coordinator.stopAll());
    const started = coordinator.start(live, { planDigest: digest, id: `beside-${boots}` });
    if (boots) await (await started).stop(); else await assert.rejects(started, { code: 'EMULATOR_BOOT_FAILED' });
    assert.equal(stopped, 1);
  }
});

test('Live Reload: o servidor que não sobe interrompe o build e a sessão falha com a causa do servidor', async t => {
  const buildSignals = [], building = gate();
  const context = await nativeLive(t, {
    adapter: async ({ portReservation }) => { await portReservation.release(); await building.promise; throw new RunnerError('MFE_START_FAILED'); },
    nativeBuilder: async ({ signal }) => { buildSignals.push(signal); building.open(); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })); },
  });
  const { live, digest, coordinator } = androidLive(context);
  t.after(() => coordinator.stopAll());
  await assert.rejects(coordinator.start(live, { planDigest: digest, id: 'server-failed' }), { code: 'MFE_START_FAILED' });
  assert.equal(buildSignals.length, 1);
  assert.equal(context.coordinator.get('server-failed')?.state ?? coordinator.get('server-failed').state, 'FAILED');
  await coordinator.stopAll();
});

test('projeto ligado ainda iniciando: a espera tem fase própria com o nome dele, e as variáveis não carregam o tempo da espera', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  const ready = gate();
  const startLinked = async () => {
    const { sessionId, remoteUrl } = await runningSession(context.root, provider.repositoryId, 'http://127.0.0.1:4401/remoteEntry.js');
    return { id: sessionId, ready: ready.promise.then(() => ({ id: sessionId, remoteUrl })) };
  };
  const linked = { ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  t.after(() => coordinator.stopAll());
  const starting = coordinator.start(linked, { planDigest: digest, id: 'waiting-link' });
  for (let i = 0; i < 400 && !(await runnerEvents(context, 'waiting-link').catch(() => [])).some(event => event.code === 'PHASE_LINKED_WAIT'); i++) await new Promise(resolve => setTimeout(resolve, 25));
  await new Promise(resolve => setTimeout(resolve, 100));
  ready.open();
  const started = await starting;
  const events = await runnerEvents(context, 'waiting-link');
  const wait = events.find(event => event.code === 'PHASE_LINKED_WAIT');
  assert.match(wait.message, /^Aguardando o projeto ligado .*first.* ficar pronto\.$/);
  const timings = events.filter(event => event.code === 'PHASE_TIMING').map(event => event.message);
  assert.ok(timings.some(message => /^Preparando as variáveis do ambiente para os scripts do projeto levou 0\.\d s\.$/.test(message)), timings.join(' | '));
  assert.ok(timings.some(message => /^Aguardando o projeto ligado .*first.* ficar pronto levou \d/.test(message)), timings.join(' | '));
  await started.stop();
});

test('Live Reload: o mesmo app que o Runner instalou e que continua no aparelho só abre; outro app, ou o app ausente, instala', async t => {
  const calls = [];
  let present = true, stamp = 'Thu Dec 18 10:00:00 2026';
  let context;
  context = await nativeLive(t, {
    files: { 'android/app/build.gradle': 'android { namespace "br.com.exemplo.app" }' },
    reservePort: async () => ({ port: 4303, host: '127.0.0.1', release: async () => {} }),
    nativeBuilder: async () => ({}),
    artifactCollector: async ({ sessionId }) => {
      const file = path.join(context.root, `app-${sessionId}.apk`);
      await writeFile(file, 'binario do app');
      return { file, kind: 'apk', sha256: hash('binario do app'), bytes: 14, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } };
    },
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      appInstalled: async () => present, installStamp: async () => stamp, installAndLaunch: async () => { calls.push('install'); return { pid: 1 }; }, launchApp: async () => { calls.push('open'); return { pid: 2 }; },
      screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
  });
  const { live, digest } = androidLive(context);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 20, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const run = async id => (await coordinator.start(live, { planDigest: digest, id })).stop();
  await run('install-a');
  await run('install-b');
  present = false;
  await run('install-c');
  present = true;
  await run('install-d');
  stamp = 'Thu Dec 18 11:30:00 2026';
  await run('install-e');
  await run('install-f');
  assert.deepEqual(calls, ['install', 'open', 'install', 'open', 'install', 'open'], 'a 1a instala; a 2a só abre; sem o app no aparelho instala; a 4a só abre; outro build instalado por fora (o aparelho diz que o app mudou) instala; a 6a só abre');
  const events = await runnerEvents(context, 'install-b');
  assert.match(events.find(event => event.code === 'PHASE_INSTALL').message, /já está em Emulador com este mesmo app: só abrindo\.$/);
});

test('Live Reload: aparelho que não guarda quando o app foi instalado (Simulador, iPhone) sempre instala de novo, e cada perfil do Android tem o próprio registro', async t => {
  const calls = [];
  let context;
  context = await nativeLive(t, {
    files: { 'android/app/build.gradle': 'android { namespace "br.com.exemplo.app" }' },
    reservePort: async () => ({ port: 4303, host: '127.0.0.1', release: async () => {} }),
    nativeBuilder: async () => ({}),
    artifactCollector: async ({ sessionId }) => {
      const file = path.join(context.root, `app-${sessionId}.apk`);
      await writeFile(file, 'binario do app');
      return { file, kind: 'apk', sha256: hash('binario do app'), bytes: 14, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } };
    },
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      appInstalled: async () => true, installAndLaunch: async () => { calls.push('install'); return { pid: 1 }; }, launchApp: async () => { calls.push('open'); return { pid: 2 }; },
      screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN' },
  });
  const { live, digest } = androidLive(context);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 20, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const run = async id => (await coordinator.start(live, { planDigest: digest, id })).stop();
  await run('stamp-a');
  await run('stamp-b');
  assert.deepEqual(calls, ['install', 'install'], 'sem o registro do aparelho nada prova que o build ainda é o do Runner: instala de novo');
});

test('a conferência de tela em branco não segura a abertura: o app já aparece como aberto e o aviso chega depois', async t => {
  const png = size => { const bytes = Buffer.alloc(size); bytes.writeUInt32BE(1080, 16); bytes.writeUInt32BE(2400, 20); return bytes; };
  const capture = gate();
  const taken = [];
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN',
      screenshot: async (_platform, _id, file) => { taken.push(1); await capture.promise; await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, png(30)); } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, renderCheck: { intervalMs: 1, limitMs: 30 }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  const started = await coordinator.start(branch, { planDigest: digest, id: 'screen-later' });
  assert.equal(started.appStatus, 'OPEN');
  assert.equal(started.state, 'RUNNING');
  assert.equal((await runnerEvents(context, 'screen-later')).some(event => event.code === 'APP_SCREEN_NOT_RENDERED'), false, 'a captura ainda nem terminou');
  capture.open();
  for (let i = 0; i < 300 && !(await runnerEvents(context, 'screen-later')).some(event => event.code === 'APP_SCREEN_NOT_RENDERED'); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok((await runnerEvents(context, 'screen-later')).some(event => event.code === 'APP_SCREEN_NOT_RENDERED'));
  await started.stop();
});

test('parar a sessão encerra a conferência de tela em segundo plano sem aviso nem erro', async t => {
  const png = size => { const bytes = Buffer.alloc(size); bytes.writeUInt32BE(1080, 16); bytes.writeUInt32BE(2400, 20); return bytes; };
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => ({ pid: 1 }), stillRunning: async () => true, terminateApp: async () => {}, appStatus: async () => 'OPEN',
      screenshot: async (_platform, _id, file) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, png(30)); } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, renderCheck: { intervalMs: 5, limitMs: 60000 }, planner: async () => ({ ...context.plan(), planDigest: digest }) });
  const started = await coordinator.start(branch, { planDigest: digest, id: 'screen-stop' });
  await started.stop();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await runnerEvents(context, 'screen-stop')).some(event => event.code === 'APP_SCREEN_NOT_RENDERED'), false);
});

for (const [name, id] of [['emulador', 'emulator-5554'], ['cabo USB', 'R58M12345AB'], ['depuração sem fio', '192.168.0.9:5555'], ['depuração sem fio pelo nome', 'adb-R58M12345AB-x1y2z3._adb-tls-connect._tcp']]) {
  for (const vpn of [false, true]) {
    test(`Android por ${name}${vpn ? ' com VPN' : ''}: o app abre em endereço de loopback pelo adb reverse, e parar desfaz a rota`, async t => {
      const reversed = [], undone = [], asked = [];
      const device = { id, name: 'Android' };
      const { begin, built } = await testingOnPhone(t, 'android', {
        deviceExtra: { ensureTarget: async () => device, listTargets: async () => [device], reversePort: async (serial, port) => { reversed.push(`${serial}:${port}`); return async () => { undone.push(`${serial}:${port}`); }; } },
        extra: { deviceHost: async options => { asked.push(options); return chooseDeviceHost({ ...options, tunnel: async () => vpn }); } },
      });
      const started = await begin('main', 'android-loopback');
      const { port } = new URL(built[0].server.url);
      assert.equal(new URL(built[0].server.url).hostname, '127.0.0.1', 'um contexto seguro para o WebView, sem 10.0.2.2 nem endereço da rede');
      assert.deepEqual(reversed, [`${id}:${port}`]);
      assert.ok(asked.length && asked.every(options => options.usb === true), 'o Android nunca olha a rede do Mac');
      await started.stop();
      assert.deepEqual(undone, [`${id}:${port}`], 'a rota some com a sessão');
    });
  }
}

const phone = { id: 'iphone:00008110-001A2B3C4D5E', name: 'iPhone de teste', physical: true };
const insecurePage = { kind: 'location', url: 'http://192.168.0.10:41000/', secure: false };
const cryptoError = { kind: 'console', level: 'error', text: "TypeError: undefined is not an object (evaluating 'crypto.subtle.importKey')" };
const eventually = async check => { for (let i = 0; i < 300 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 10)); };
const quiet = () => new Promise(resolve => setTimeout(resolve, 150));
const runnerCodes = async (context, id) => (await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', id), sessionId: id, reader: true }).query({ channel: 'runner' })).map(event => event.code);

async function insecureIphone(t, { device = phone, deviceExtra = {} } = {}) {
  const restarted = [];
  const holder = { device };
  const setup = await testingOnPhone(t, 'ios', {
    builder: async ({ work }) => { await mkdir(path.join(work, 'ios/App/App/public'), { recursive: true }); await writeFile(path.join(work, 'ios/App/App/public/index.html'), '<html><head></head><body></body></html>'); },
    deviceExtra: { ensureTarget: async () => holder.device, listTargets: async () => [holder.device], ...deviceExtra },
    extra: { deviceHost: async () => ({ kind: 'ipv4', host: '192.168.0.10', bind: '127.0.0.1' }), hostResolves: async () => true,
      startLinked: async given => { restarted.push(given); return { id: 'next', ready: Promise.resolve() }; } },
  });
  return { ...setup, restarted, holder };
}

test('iPhone de verdade: contexto inseguro com erro de WebCrypto refaz a sessão empacotada, e a próxima no mesmo aparelho já começa assim', async t => {
  const { context, coordinator, begin, built, restarted } = await insecureIphone(t);
  const first = await begin('main', 'secure-a');
  assert.match(built[0].server.url, /^http:\/\/192\.168\.0\.10:/, 'a primeira sessão usa o endereço do Mac');
  await coordinator.recordObserved('secure-a', [insecurePage, cryptoError]);
  await eventually(() => restarted.length);
  assert.equal(restarted.length, 1);
  assert.deepEqual([restarted[0].platform, restarted[0].ref, restarted[0].repositoryId], ['ios', 'main', ID], 'a sessão é refeita com as mesmas escolhas');
  await eventually(() => coordinator.get('secure-a').state === 'STOPPED');
  assert.equal(coordinator.get('secure-a').state, 'STOPPED');
  assert.ok(await isPackagedPhone(context.root, ID, phone.id), 'guardado por projeto e aparelho');
  assert.ok((await runnerCodes(context, 'secure-a')).includes('APP_NEEDS_SECURE_ORIGIN'), 'a linha diz o que aconteceu');
  assert.ok(!(await runnerCodes(context, 'secure-a')).includes('SESSION_STOPPED_BY_USER'), 'não foi a pessoa que parou');
  const second = await begin('main', 'secure-b');
  assert.equal(second.state, 'RUNNING');
  assert.equal(built.length, 2);
  assert.equal(built[1].server, undefined, 'o app abre empacotado, na origem segura dele');
  assert.equal(second.live, undefined, 'sem recarga automática');
  assert.ok((await runnerCodes(context, 'secure-b')).includes('APP_NEEDS_SECURE_ORIGIN'));
  await second.stop(); await first.stop().catch(() => {});
  assert.equal(restarted.length, 1, 'a sessão empacotada não dispara outra troca');
});

test('iPhone de verdade: o erro durante a splash, antes da sessão ficar pronta, também refaz a sessão', async t => {
  let handle;
  const { coordinator, begin, restarted } = await insecureIphone(t, { deviceExtra: { installAndLaunch: async () => { await handle.recordObserved('secure-splash', [insecurePage, cryptoError]); await eventually(() => restarted.length); return { pid: 1 }; } } });
  handle = coordinator;
  await begin('main', 'secure-splash').catch(() => {});
  await eventually(() => restarted.length);
  assert.equal(restarted.length, 1);
  await eventually(() => ['STOPPED', 'FAILED'].includes(coordinator.get('secure-splash').state));
  assert.equal(coordinator.get('secure-splash').state, 'STOPPED');
});

test('iPhone de verdade: o erro duas vezes e depois do login troca uma vez só', async t => {
  const { coordinator, begin, restarted } = await insecureIphone(t);
  await begin('main', 'secure-twice');
  await coordinator.recordObserved('secure-twice', [insecurePage]);
  await new Promise(resolve => setTimeout(resolve, 60));
  await Promise.all([coordinator.recordObserved('secure-twice', [cryptoError, cryptoError]), coordinator.recordObserved('secure-twice', [cryptoError])]);
  await eventually(() => restarted.length);
  await quiet();
  assert.equal(restarted.length, 1);
});

test('iPhone de verdade: sem falso positivo, contexto inseguro sem o erro, ou o erro sem contexto inseguro, não mudam nada', async t => {
  const { context, coordinator, begin, built, restarted } = await insecureIphone(t);
  const started = await begin('main', 'secure-none');
  await coordinator.recordObserved('secure-none', [{ kind: 'console', level: 'error', text: 'TypeError: x is not a function' }, { kind: 'console', level: 'error', text: 'A sutil diferença entre os números' }]);
  await coordinator.recordObserved('secure-none', [insecurePage, { kind: 'console', level: 'error', text: 'Falha ao carregar o perfil' }, { kind: 'console', level: 'log', text: 'crypto.subtle depende de HTTPS' }]);
  await coordinator.recordObserved('secure-none', [{ ...insecurePage, secure: true }, cryptoError]);
  await quiet();
  assert.equal(restarted.length, 0);
  assert.equal(coordinator.get('secure-none').state, 'RUNNING');
  assert.equal(await isPackagedPhone(context.root, ID, phone.id), false);
  assert.equal(built.length, 1);
  await started.stop();
});

test('iPhone de verdade: a pessoa parando durante a troca cancela a troca, e outro iPhone que não teve o problema segue no Live Reload', async t => {
  const { context, coordinator, begin, built, restarted, holder } = await insecureIphone(t);
  const first = await begin('main', 'secure-stop');
  await coordinator.recordObserved('secure-stop', [insecurePage]);
  await coordinator.recordObserved('secure-stop', [cryptoError]);
  const stopped = coordinator.stop('secure-stop');
  await stopped;
  await quiet();
  assert.equal(restarted.length, 0, 'quem parou foi a pessoa: nada é refeito');
  holder.device = { ...phone, id: 'iphone:00008110-FFFFFFFFFFFF', name: 'Outro iPhone' };
  const other = await begin('main', 'secure-other');
  assert.match(built.at(-1).server.url, /^http:\/\/192\.168\.0\.10:/, 'outro aparelho, outra história: continua no endereço do Mac');
  assert.equal(await isPackagedPhone(context.root, ID, holder.device.id), false);
  await other.stop(); await first.stop().catch(() => {});
});

test('iPhone de verdade: se refazer a sessão falha, o log diz a causa e a sessão não fica em laço', async t => {
  const { context, coordinator, begin, restarted } = await insecureIphone(t);
  const started = await begin('main', 'secure-fail');
  await coordinator.recordObserved('secure-fail', [insecurePage, cryptoError]);
  await eventually(() => restarted.length);
  assert.equal(restarted.length, 1);
  await eventually(() => coordinator.get('secure-fail').state === 'STOPPED');
  await started.stop().catch(() => {});
  assert.ok(!(await runnerCodes(context, 'secure-fail')).includes('APP_PACKAGED_RESTART_FAILED'));
});

test('projeto ligado parado pela pessoa enquanto o app ainda inicia: o app registra "parado por você", não o aviso de topo', async t => {
  const seen = [];
  const context = await setup(t, { contract: { requires: [{ name: 'remote:first', variable: 'FIRST_URL' }] }, adapter: settleAdapter(seen) });
  const provider = await producerSession(context.root, 'first', { name: 'remote:first', path: '/remoteEntry.js' });
  for (const old of await listSessions(context.root)) if (old.repositoryId === provider.repositoryId && old.state === 'RUNNING') await writeFile(path.join(context.root, 'sessions', old.id, 'session.json'), JSON.stringify({ ...old, state: 'STOPPED' }));
  let stopProvider;
  const startLinked = async () => ({ id: 'provider', ready: new Promise((_, reject) => { stopProvider = () => reject(new DOMException(STOPPED_BY_YOU, 'AbortError')); }) });
  const linked = { ...intent, links: [{ repositoryId: provider.repositoryId, sourceMode: 'local' }] };
  const { digest, coordinator } = linkedCoordinator(context, linked, { startLinked });
  const starting = coordinator.start(linked, { planDigest: digest, id: 'by-you-host' });
  let early;
  for (let attempt = 0; attempt < 300 && !early?.length; attempt++) { await new Promise(resolve => setTimeout(resolve, 50)); early = (await stateOf(context.root, 'by-you-host').catch(() => ({}))).links; }
  stopProvider();
  const host = await starting;
  const link = (await stateOf(context.root, 'by-you-host')).links[0];
  assert.deepEqual([link.source, link.fallbackReason], ['published', 'stopped-by-you']);
  await host.stop();
});

// An app a failed start left on the device goes like the one a stop removes: not an Install, not what the person kept, not what another live session runs.
const failedAfterInstall = async (t, id, { launched = { pid: 1 } } = {}) => {
  const removed = [];
  const context = await nativeLive(t, {
    nativeBuilder: async () => ({}),
    artifactCollector: async () => ({ file: '/fixture/app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'br.com.exemplo.app', signature: { status: 'DEBUG' } }),
    devices: { ensureTarget: async () => ({ id: 'emulator-5554', name: 'Emulador' }), listTargets: async () => [{ id: 'emulator-5554', name: 'Emulador' }], reversePort: async () => async () => {},
      installAndLaunch: async () => launched, screenshot: async () => { throw new Error('sem captura'); }, stillRunning: async () => false, terminateApp: async () => {},
      uninstallApp: async (...args) => { removed.push(args.slice(0, 3)); return true; } },
  });
  const branch = { ...intent, platform: 'android' };
  const digest = computeSessionPlanDigest(branch, context.plan().evidence);
  const coordinator = createSessionCoordinator({ ...context.dependencies, firstScreenMs: 50, observeApp: () => ({ stop: async () => {} }), planner: async () => ({ ...context.plan(), planDigest: digest }) });
  t.after(() => coordinator.stopAll());
  await assert.rejects(coordinator.start(branch, { planDigest: digest, id }), { code: 'APP_CRASHED' });
  const logs = await sessionLogStore({ sessionRoot: path.join(context.root, 'sessions', id), sessionId: id, reader: true }).query({ channel: 'runner' });
  return { removed, logs, coordinator };
};

test('sessão que falha na partida depois de instalar tira o app do aparelho, como o parar', async t => {
  const { removed, logs } = await failedAfterInstall(t, 'failed-removal');
  assert.deepEqual(removed, [['android', 'emulator-5554', 'br.com.exemplo.app']]);
  assert.match(logs.find(event => event.code === 'APP_REMOVED').message, /O app foi removido de Emulador/);
});

test('sessão que falha na partida mantém o app que a pessoa não deixou apagar', async t => {
  const { removed, logs } = await failedAfterInstall(t, 'failed-kept', { launched: { pid: 1, kept: 'store' } });
  assert.deepEqual(removed, []);
  assert.equal(logs.some(event => event.code === 'APP_REMOVED'), false);
});

test('parar no instante em que a sessão aparece termina parada, sem erro', async t => {
  const { coordinator, planDigest } = await setup(t);
  const starting = coordinator.start(intent, { planDigest, id: '11111111-1111-4111-8111-111111111111' });
  starting.catch(() => {});
  while (!coordinator.states().length) await new Promise(resolve => setImmediate(resolve));
  assert.equal((await coordinator.stop('11111111-1111-4111-8111-111111111111')).state, 'STOPPED');
  await assert.rejects(starting, { name: 'AbortError' });
});
