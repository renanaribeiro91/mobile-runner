import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, readFile, readdir, mkdir, writeFile, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { processIdentity } from '../../../src/shared/files/locks/process-identity.mjs';
import { killTree } from '../../../src/shared/process/termination/kill-tree.mjs';

const serverUrl = new URL('../../../src/entrypoints/core/lifecycle/server.mjs', import.meta.url).href;
const coordinatorUrl = new URL('../../../src/contexts/sessions/application/start/start-session.mjs', import.meta.url).href;
const digestUrl = new URL('../../../src/contexts/sessions/domain/plan/plan-digest.mjs', import.meta.url).href;
const portsUrl = new URL('../../../src/shared/process/ports/ports.mjs', import.meta.url).href;
const checkout = fileURLToPath(new URL('../../..', import.meta.url));

const guardianFixtureCli = `
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const args = process.argv.slice(2);
const port = Number(process.env.MR_PORT);
spawn(process.execPath, ['-e',
  'require("fs").writeFileSync("descendant-ready", "yes"); process.on("SIGTERM", () => {require("fs").writeFileSync("descendant-stopped", "yes"); process.exit(0)}); setInterval(() => {}, 1000)'],
  { cwd: process.cwd(), stdio: 'ignore', shell: false });
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ready');
}).listen(port, '127.0.0.1');
`;

// Each instance imports the real core in its own Node process, with its own IPC
// port. The injected coordinator exercises actual v3 persistence without Git,
// npm, an Angular build, or a real app process.
const coreScript = `
  import { EventEmitter } from 'node:events';
  import net from 'node:net';
  import { mkdir, writeFile } from 'node:fs/promises';
  import path from 'node:path';
  const port = new EventEmitter();
  port.postMessage = message => process.send({ kind: 'reply', message });
  process.parentPort = port;
  const fixtures = new Map();
  process.on('message', async data => {
    if (data.kind === 'rpc') { port.emit('message', { data: data.message }); return; }
    if (data.kind === 'stop-fixture') {
      void fixtures.get(data.sessionId)?.stop(data.sessionId).catch(error => {
        process.send({ kind: 'fixture-error', error: error.code ?? error.message });
      });
      return;
    }
    if (data.kind !== 'start-fixture') return;
    try {
      const [{ createSessionCoordinator }, { computeSessionPlanDigest }] = await Promise.all([
        import(${JSON.stringify(coordinatorUrl)}), import(${JSON.stringify(digestUrl)}),
      ]);
      // A free port of this machine: a real session of the person may already hold 4201.
      const devPort = await new Promise(resolve => { const probe = net.createServer(); probe.listen(0, '127.0.0.1', () => { const { port: free } = probe.address(); probe.close(() => resolve(free)); }); });
      const intent = { repositoryId: 'fixture', stage: 'dsv', platform: 'web', sourceMode: 'local' };
      const evidence = { commitSha: data.commitSha ?? 'a'.repeat(40), dependencyKey: 'b'.repeat(64), configDigest: 'c'.repeat(64) };
      const planDigest = computeSessionPlanDigest(intent, evidence);
      const dependencies = {
        planner: async () => ({ status: 'READY', items: [{ status: 'ok' }], evidence, planDigest }),
      };
      const realGuardian = data.mode === 'REAL_GUARDIAN';
      if (data.mode === 'RUNNING' || data.mode === 'STOPPING' || realGuardian) {
        Object.assign(dependencies, {
          // The project's web command is injected (the real guardian runs the staged "ng" fixture with it).
          runProfileResolver: () => ({ command: realGuardian ? ['ng', 'serve'] : ['npm', 'start'] }),
          catalog: async () => [{ id: 'fixture', checkoutPath: data.checkout, manifest: {
            id: 'fixture', kind: 'app', adapterId: 'angular-app-web', angularProject: 'fixture',
            serveTarget: 'serve', stages: { dsv: { angularConfiguration: null } }, devServer: { port: devPort },
          } }],
          inspectSource: async () => ({ sha: evidence.commitSha }),
          stageSource: async ({ destination, sha }) => {
            await mkdir(destination, { recursive: true });
            await writeFile(path.join(destination, 'keep.txt'), 'preserve');
            if (realGuardian) {
              const bin = path.join(destination, 'node_modules/@angular/cli/bin');
              await mkdir(bin, { recursive: true });
              await writeFile(path.join(bin, 'ng.js'), ${JSON.stringify(guardianFixtureCli)});
              await writeFile(path.join(destination, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0' }));
            }
            return { destination, sha };
          },
          runtimeResolver: async () => ({ version: '20.11.1', nodePath: process.execPath, npmCliPath: 'npm' }),
          npmrcReader: async () => ({}),
          registryResolver: () => 'https://registry.example.invalid/',
          fingerprintDependencies: async () => ({ key: evidence.dependencyKey }),
          installDependencies: async () => ({ key: evidence.dependencyKey }),
          materializer: async () => ({ configDigest: evidence.configDigest, env: {} }),
          reservePort: realGuardian ? async () => (await import(${JSON.stringify(portsUrl)})).reserveLoopbackPort()
            : async () => ({ port: devPort, release: async () => {} }),
          ...(!realGuardian && { adapter: async ({ onStarted, port }) => {
            await onStarted({ pid: process.pid, guardianPid: process.pid });
            return { port, serverUrl: 'http://127.0.0.1:' + devPort, readiness: 'HTTP_READY',
              appReady: 'UNVERIFIED', completed: new Promise(() => {}),
              // STOPPING is durably persisted before stop() can resolve.
              stop: () => new Promise(() => {}),
            };
          } }),
        });
      } else {
        // Holds the real session in STARTING after its state and receipt are written.
        dependencies.catalog = () => new Promise(() => {});
      }
      const coordinator = createSessionCoordinator(dependencies);
      fixtures.set(data.sessionId, coordinator);
      void coordinator.start(intent, { id: data.sessionId, planDigest }).catch(error => {
        process.send({ kind: 'fixture-error', error: error.code ?? error.message });
      });
    } catch (error) {
      process.send({ kind: 'fixture-error', error: error.code ?? error.message });
    }
  });
  await import(${JSON.stringify(serverUrl)});
  process.send({ kind: 'ready' });
`;

async function waitForState(file, predicate, failure, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (failure()) throw new Error(`Fixture failed: ${failure()}`);
    try {
      const value = JSON.parse(await readFile(file, 'utf8'));
      if (predicate(value)) return value;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await delay(20);
  }
  throw new Error(`Timed out waiting for persisted session state: ${file}`);
}

async function waitFor(predicate, description, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(40);
  }
  assert.fail(`Timed out waiting for ${description}`);
}

async function canBindPort(port) {
  const server = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    return true;
  } catch (error) {
    if (error.code === 'EADDRINUSE') return false;
    throw error;
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
  }
}

async function launchCore(root, children) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', coreScript], {
    env: { ...process.env, MR_DATA_DIR: root },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'], shell: false,
  });
  children.add(child);
  const pending = new Map();
  let failure = null;
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Core did not become ready')), 10000);
    child.once('error', reject);
    child.once('exit', (code, signal) => reject(new Error(`Core exited during startup: ${code}/${signal}`)));
    child.on('message', data => {
      if (data.kind === 'ready') { clearTimeout(timeout); resolve(); }
      if (data.kind === 'fixture-error') failure = data.error;
      if (data.kind === 'reply') {
        const waiter = pending.get(data.message.id);
        if (waiter) { pending.delete(data.message.id); waiter(data.message); }
      }
    });
  });
  await ready;
  let counter = 0;
  return {
    child,
    fixtureFailure: () => failure,
    startFixture: (sessionId, options = {}) => child.send({ kind: 'start-fixture', sessionId, ...options }),
    stopFixture: sessionId => child.send({ kind: 'stop-fixture', sessionId }),
    rpc: (channel, payload = {}) => new Promise((resolve, reject) => {
      const id = ++counter;
      const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`IPC timeout: ${channel}`)); }, 10000);
      pending.set(id, result => { clearTimeout(timeout); resolve(result); });
      child.send({ kind: 'rpc', message: { id, channel, payload } }, error => {
        if (error) { clearTimeout(timeout); pending.delete(id); reject(error); }
      });
    }),
  };
}

test('Core SIGKILL com adapter Angular real: guardian encerra árvore, porta e reconcilia receipt v3',
  { timeout: 40000, concurrency: false }, async t => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-guardian-crash-')));
    const children = new Set();
    let ownerIdentity;
    t.after(async () => {
      await Promise.all([...children].map(async child => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const exited = once(child, 'exit').catch(() => {});
        child.kill('SIGKILL');
        await exited;
      }));
      if (ownerIdentity) {
        if (await processIdentity(ownerIdentity.guardianPid) === ownerIdentity.guardianStartedAt)
          process.kill(ownerIdentity.guardianPid, 'SIGTERM');
        if (await processIdentity(ownerIdentity.pid) === ownerIdentity.startedAt)
          await killTree(ownerIdentity.pid);
      }
      await rm(root, { recursive: true, force: true });
    });
    const git = await resolveBinary('git');
    const commitSha = execFileSync(git, ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const owner = await launchCore(root, children);
    assert.equal((await owner.rpc('settings.set', {})).ok, true);
    const spectator = spawn(process.execPath, ['-e',
      'process.send({ ready: true }); process.on("message", () => process.send({ alive: true })); setInterval(() => {}, 1000);'],
      { env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], shell: false });
    children.add(spectator);
    assert.deepEqual((await once(spectator, 'message'))[0], { ready: true });

    const sessionId = randomUUID();
    const sessionRoot = path.join(root, 'sessions', sessionId);
    const stateFile = path.join(sessionRoot, 'state.json');
    owner.startFixture(sessionId, { mode: 'REAL_GUARDIAN', checkout, commitSha });
    const running = await waitForState(stateFile, s => s.state === 'RUNNING', owner.fixtureFailure, 15000);
    ownerIdentity = running.processOwner;
    assert.equal(running.schemaVersion, 3);
    assert.notEqual(ownerIdentity.pid, owner.child.pid);
    assert.notEqual(ownerIdentity.guardianPid, owner.child.pid);
    assert.notEqual(ownerIdentity.pid, ownerIdentity.guardianPid);
    assert.equal(await processIdentity(ownerIdentity.pid), ownerIdentity.startedAt);
    assert.equal(await processIdentity(ownerIdentity.guardianPid), ownerIdentity.guardianStartedAt);
    assert.equal(running.readiness, 'HTTP_READY');
    assert.equal(running.appReady, 'UNVERIFIED');
    assert.equal((await fetch(running.serverUrl)).status, 200);
    await waitFor(async () => {
      try { return (await readFile(path.join(sessionRoot, 'workspace/descendant-ready'), 'utf8')) === 'yes'; }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    }, 'descendant process startup');
    assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts',
      `state-${String(running.sequence).padStart(8, '0')}.json`), 'utf8')), running);

    const exited = once(owner.child, 'exit');
    assert.equal(owner.child.kill('SIGKILL'), true);
    assert.deepEqual(await exited, [null, 'SIGKILL']);
    await waitFor(async () => {
      try { return (await readFile(path.join(sessionRoot, 'workspace/descendant-stopped'), 'utf8')) === 'yes'; }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    }, 'guardian signaling descendant');
    await waitFor(() => canBindPort(running.port), 'released Angular port');
    await waitFor(async () => !await processIdentity(ownerIdentity.guardianPid), 'guardian exit');

    const restarted = await launchCore(root, children);
    assert.equal((await restarted.rpc('settings.set', {})).ok, true);
    const list = await restarted.rpc('session.list');
    assert.equal(list.ok, true);
    assert.equal(list.result.find(s => s.id === sessionId)?.state, 'FAILED');
    const recovered = JSON.parse(await readFile(stateFile, 'utf8'));
    assert.equal(recovered.state, 'FAILED');
    assert.equal(recovered.reason, 'PROCESS_EXITED');
    assert.equal(recovered.sequence, running.sequence + 1);
    assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts',
      `state-${String(recovered.sequence).padStart(8, '0')}.json`), 'utf8')), recovered);
    assert.equal(await readFile(path.join(sessionRoot, 'workspace/keep.txt'), 'utf8'), 'preserve');
    assert.equal((await restarted.rpc('session.stop', { sessionId })).result.state, 'FAILED');
    const alive = once(spectator, 'message');
    spectator.send('ping');
    assert.deepEqual((await alive)[0], { alive: true });
  });

test('dois cores: SIGKILL em STARTING e restart preserva ownership e journal v3', { timeout: 30000 }, async t => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-core-crash-')));
  const children = new Set();
  t.after(async () => {
    await Promise.all([...children].map(async child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, 'exit').catch(() => {});
      child.kill('SIGKILL'); // Every PID belongs to this test only.
      await exited;
    }));
    await rm(root, { recursive: true, force: true });
  });

  const owner = await launchCore(root, children);
  assert.equal((await owner.rpc('settings.set', {})).ok, true);
  const ownerLock = JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8'));
  assert.equal(ownerLock.pid, owner.child.pid);

  const contender = await launchCore(root, children);
  assert.equal((await contender.rpc('settings.set', {})).error.code, 'RUNNER_BUSY');
  assert.equal(JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8')).pid, owner.child.pid);

  // An unrelated, test-owned process in the same temporary data directory
  // must survive recovery; only the core spawned above is deliberately killed.
  const spectator = spawn(process.execPath, ['-e',
    'process.send({ ready: true }); process.on("message", () => process.send({ alive: true })); setInterval(() => {}, 1000);'], {
    env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], shell: false,
  });
  children.add(spectator);
  assert.deepEqual((await once(spectator, 'message'))[0], { ready: true });

  const sessionId = randomUUID();
  owner.startFixture(sessionId);
  const sessionRoot = path.join(root, 'sessions', sessionId);
  const stateFile = path.join(sessionRoot, 'state.json');
  const starting = await waitForState(stateFile, s => s.state === 'STARTING' && s.sequence === 2, owner.fixtureFailure);
  assert.equal(starting.schemaVersion, 3);
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts/state-00000002.json'), 'utf8')), starting);
  const seen = await contender.rpc('session.list');
  assert.equal(seen.ok, true);
  assert.equal(seen.result.find(s => s.id === sessionId)?.state, 'STARTING');

  await mkdir(path.join(sessionRoot, 'workspace'));
  await writeFile(path.join(sessionRoot, 'workspace', 'keep.txt'), 'preserve');
  const exited = once(owner.child, 'exit');
  assert.equal(owner.child.kill('SIGKILL'), true);
  const [code, signal] = await exited;
  assert.equal(code, null);
  assert.equal(signal, 'SIGKILL');
  assert.equal(JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8')).pid, owner.child.pid);

  const incompleteId = randomUUID();
  const incompleteRoot = path.join(root, 'sessions', incompleteId);
  await mkdir(path.join(incompleteRoot, 'receipts'), { recursive: true });

  const restarted = await launchCore(root, children);
  assert.equal((await restarted.rpc('settings.set', {})).ok, true);
  const replacementLock = JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8'));
  assert.equal(replacementLock.pid, restarted.child.pid);
  assert.notEqual(replacementLock.pid, ownerLock.pid);
  assert.equal((await contender.rpc('settings.set', {})).error.code, 'RUNNER_BUSY');

  const sessions = await restarted.rpc('session.list');
  assert.equal(sessions.ok, true);
  assert.equal(sessions.result.some(s => s.id === incompleteId), false);
  assert.deepEqual(await readdir(incompleteRoot), ['receipts']);
  const recovered = sessions.result.find(s => s.id === sessionId);
  assert.equal(recovered?.state, 'FAILED');
  assert.equal(recovered.reason, 'PROCESS_EXITED');
  assert.equal(recovered.sequence, starting.sequence + 1);
  assert.deepEqual(JSON.parse(await readFile(path.join(sessionRoot, 'receipts/state-00000003.json'), 'utf8')),
    JSON.parse(await readFile(stateFile, 'utf8')));
  assert.equal(await readFile(path.join(sessionRoot, 'workspace/keep.txt'), 'utf8'), 'preserve');
  assert.equal((await restarted.rpc('session.stop', { sessionId })).result.state, 'FAILED');
  const stillAlive = once(spectator, 'message');
  spectator.send('ping');
  assert.deepEqual((await stillAlive)[0], { alive: true });
});

for (const state of ['RUNNING', 'STOPPING']) {
  test(`SIGKILL do owner em ${state}: reconciliação preserva dataDir e processo alheio`,
    { timeout: 30000, concurrency: false }, async t => {
      const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-core-crash-')));
      const children = new Set();
      t.after(async () => {
        await Promise.all([...children].map(async child => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          const exited = once(child, 'exit').catch(() => {});
          child.kill('SIGKILL'); // Only subprocesses created by this test.
          await exited;
        }));
        await rm(root, { recursive: true, force: true });
      });

      // Only Git reads against the Runner checkout; the fixture creates no commits or builds.
      const git = await resolveBinary('git');
      const commitSha = execFileSync(git, ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const marker = path.join(root, 'keep-data-dir.txt');
      await writeFile(marker, 'data-preserved');

      const owner = await launchCore(root, children);
      assert.equal((await owner.rpc('settings.set', {})).ok, true);
      const contender = await launchCore(root, children);
      assert.equal((await contender.rpc('settings.set', {})).error.code, 'RUNNER_BUSY');

      const spectator = spawn(process.execPath, ['-e',
        'process.send({ ready: true }); process.on("message", () => process.send({ alive: true })); setInterval(() => {}, 1000);'], {
        env: { ...process.env, MR_DATA_DIR: root }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], shell: false,
      });
      children.add(spectator);
      assert.deepEqual((await once(spectator, 'message'))[0], { ready: true });
      assert.notEqual(spectator.pid, owner.child.pid);

      const sessionId = randomUUID();
      const sessionRoot = path.join(root, 'sessions', sessionId);
      const stateFile = path.join(sessionRoot, 'state.json');
      owner.startFixture(sessionId, { mode: state, checkout, commitSha });
      const running = await waitForState(stateFile, s => s.state === 'RUNNING', owner.fixtureFailure);
      assert.equal(running.schemaVersion, 3);
      assert.equal(running.processOwner.pid, owner.child.pid);
      assert.equal(running.processOwner.guardianPid, owner.child.pid);
      assert.ok(running.processOwner.startedAt);
      assert.ok(running.processOwner.guardianStartedAt);
      assert.equal(await readFile(path.join(sessionRoot, 'workspace/keep.txt'), 'utf8'), 'preserve');

      if (state === 'STOPPING') owner.stopFixture(sessionId);
      const persisted = state === 'STOPPING'
        ? await waitForState(stateFile, s => s.state === 'STOPPING', owner.fixtureFailure)
        : running;
      const lastReceipt = path.join(sessionRoot, 'receipts', `state-${String(persisted.sequence).padStart(8, '0')}.json`);
      assert.deepEqual(JSON.parse(await readFile(lastReceipt, 'utf8')), persisted);

      const exited = once(owner.child, 'exit');
      assert.equal(owner.child.kill('SIGKILL'), true);
      assert.deepEqual(await exited, [null, 'SIGKILL']);

      const restarted = await launchCore(root, children);
      assert.equal((await restarted.rpc('settings.set', {})).ok, true);
      assert.equal(JSON.parse(await readFile(path.join(root, 'runner.lock'), 'utf8')).pid, restarted.child.pid);
      assert.equal((await contender.rpc('settings.set', {})).error.code, 'RUNNER_BUSY');

      const list = await restarted.rpc('session.list');
      assert.equal(list.ok, true);
      const recovered = list.result.find(s => s.id === sessionId);
      assert.equal(recovered?.state, 'FAILED');
      assert.equal(recovered.reason, 'PROCESS_EXITED');
      assert.equal(recovered.sequence, persisted.sequence + 1);
      const onDisk = JSON.parse(await readFile(stateFile, 'utf8'));
      assert.equal(onDisk.state, 'FAILED');
      assert.equal(onDisk.reason, 'PROCESS_EXITED');
      assert.equal(onDisk.sequence, persisted.sequence + 1);
      assert.deepEqual(JSON.parse(await readFile(lastReceipt, 'utf8')), persisted);
      const recoveryReceipt = path.join(sessionRoot, 'receipts', `state-${String(onDisk.sequence).padStart(8, '0')}.json`);
      assert.deepEqual(JSON.parse(await readFile(recoveryReceipt, 'utf8')), onDisk);
      assert.equal(await readFile(marker, 'utf8'), 'data-preserved');
      assert.equal(await readFile(path.join(sessionRoot, 'workspace/keep.txt'), 'utf8'), 'preserve');

      const stop = await restarted.rpc('session.stop', { sessionId });
      assert.equal(stop.ok, true);
      assert.equal(stop.result.state, 'FAILED');
      const alive = once(spectator, 'message');
      spectator.send('ping');
      assert.deepEqual((await alive)[0], { alive: true });
    });
}
