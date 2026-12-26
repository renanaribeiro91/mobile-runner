import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, readFile, writeFile, chmod, rm, symlink } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from '../../../support/core/helpers.mjs';
import { reserveLoopbackPort } from '../../../../src/shared/process/ports/ports.mjs';
import { startWebServer } from '../../../../src/contexts/build/infrastructure/web-server/process/start-web-server.mjs';
import { createLogStore } from '../../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs';
import { fetchLocal } from '../../../../src/shared/network/loopback.mjs';

const fakeAngular = `
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const args = process.argv.slice(2);
const flag = name => args[args.indexOf(name) + 1];
const mode = process.env.FAKE_MODE;
if (mode === 'EXIT') process.exit(9);
if (mode === 'EXIT_ERROR') { console.error('Error: EADDRINUSE address already in use'); setTimeout(() => process.exit(9), 100); }
if (mode === 'HANG') { fs.writeFileSync('hanging-ready', 'yes'); setInterval(() => {}, 1000); }
else if (mode !== 'EXIT_ERROR') {
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  const remote = '/' + version + '/' + (process.env.FAKE_ARTIFACT || 'remoteEntry.js');
  let grandchild;
  if (mode === 'TREE') grandchild = spawn(process.execPath,
    ['-e', 'require("fs").writeFileSync("grandchild-ready", "yes");process.on("SIGTERM",()=>{require("fs").writeFileSync("grandchild-stopped", "yes");process.exit(0)});setInterval(()=>{},1000)'],
    { cwd: process.cwd(), shell: false, stdio: 'ignore' });
  const server = http.createServer((req, res) => {
    if (!['NO_REMOTE', 'COMPILE_ERROR'].includes(mode) && (req.url === remote || req.url === '/health' || req.url === '/asset.js')) {
      res.writeHead(200, { 'Content-Type': mode === 'HTML' ? 'text/html' : 'application/javascript' });
      if (mode === 'HTML_SPLIT') { res.write('<ht'); setTimeout(() => res.end('ml><body>fallback</body></html>'), 20); }
      else res.end(mode === 'HTML' ? '<html><body>index fallback</body></html>' : 'export const remote = true;');
    } else { res.writeHead(404); res.end('Not Found'); }
  });
  server.listen(Number(process.env.MR_PORT || flag('--port')), process.env.MR_HOST || flag('--host'), () => {
    fs.writeFileSync('capture.json', JSON.stringify({
      args, execPath: process.execPath, cwd: process.cwd(),
      allowed: process.env.RUNNER_TEST_ALLOWED, secret: process.env.RUNNER_TEST_SECRET,
      home: process.env.HOME, tmp: process.env.TMPDIR, polling: process.env.WATCHPACK_POLLING,
    }));
    if (mode === 'COMPILE_ERROR') console.log("Error: src/app.ts:3:10 - error TS2305: Module './models' has no exported member 'Resposta'.\\n\\n✖ Failed to compile.");
    if (mode === 'SPLIT_OUTPUT') {
      process.stdout.write('Error: unexpected ' + 'PIECED_');
      setTimeout(() => {
        process.stdout.write('SECRET_SENTINEL\\n');
        fs.writeFileSync('split-output-done', 'yes');
      }, 15);
    } else console.log('PRIVATE_SENTINEL');
    console.error('PRIVATE_SENTINEL');
  });
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
`;

async function setup(t, { mode, version = '3.4.5-beta.2', project = 'sample-app' } = {}) {
  const sessionRoot = await fixture(t);
  const workspace = path.join(sessionRoot, 'workspaces', 'custom-repo');
  const bin = path.join(workspace, 'node_modules/@angular/cli/bin');
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(bin, 'ng.js'), fakeAngular);
  await writeFile(path.join(workspace, 'package.json'), JSON.stringify({ name: project, version }));
  const reservation = await reserveLoopbackPort();
  const port = reservation.port;
  await reservation.release();
  const manifest = {
    id: 'example.another-repo', kind: 'mfe', adapterId: 'angular-mfe-web',
    angularProject: project, serveTarget: 'serve',
    stages: { dsv: { angularConfiguration: 'development' }, prod: { angularConfiguration: null } },
    devServer: { port: 4202, servePath: '/irrelevant/' },
    provides: { remoteName: 'example', entryArtifact: 'remoteEntry.js' },
  };
  const args = { manifest, sessionRoot, workspace, stage: 'dsv', port,
    nodePath: process.execPath, command: ['ng'], readyPath: '/health', outputPath: '/asset.js',
    env: { RUNNER_TEST_ALLOWED: 'expected', ...(mode ? { FAKE_MODE: mode } : {}) }, idleMs: 2500 };
  return args;
}

async function assertPortReleased(port) {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', resolve);
  });
  await new Promise(resolve => probe.close(resolve));
}

async function waitForFile(file) {
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    try { await access(file); return; } catch { await delay(35); }
  }
  assert.fail('Fixture did not create expected file');
}

test('declared commands expose only declared outputs and report HTTP readiness', async t => {
  const args = await setup(t);
  await writeFile(path.join(args.workspace, 'server.js'), `
    const http = require('node:http');
    http.createServer((req, res) => res.end('ready')).listen(Number(process.env.MR_PORT), process.env.MR_HOST);
  `);
  args.command = ['node', 'server.js'];
  args.readyPath = '/health';
  delete args.outputPath;
  const first = await startWebServer(args);
  assert.equal(first.readiness, 'HTTP_READY');
  assert.equal(first.remoteUrl, undefined);
  await first.stop();
  args.outputPath = '/asset.js';
  const second = await startWebServer(args);
  t.after(() => second.stop());
  assert.equal(second.remoteUrl, `${second.serverUrl}/asset.js`);
  assert.equal(second.readiness, 'REMOTE_HTTP_READY');
});

test('o comando declarado recebe a porta reservada no lugar de ${PORT}', async t => {
  const args = await setup(t);
  await writeFile(path.join(args.workspace, 'serve.mjs'), `
    import http from 'node:http';
    const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
    http.createServer((req, res) => res.end('ready')).listen(port, 'localhost');
  `);
  args.command = ['node', 'serve.mjs', '--port', '${PORT}'];
  delete args.outputPath;
  const running = await startWebServer(args);
  t.after(() => running.stop());
  assert.equal(running.readiness, 'HTTP_READY');
  assert.equal(running.port, args.port);
});

test('variável que sobra no comando nunca chega ao processo', async t => {
  const args = await setup(t);
  args.command = ['node', 'serve.mjs', '--port', '${NAO_EXISTE}'];
  await assert.rejects(startWebServer(args), { code: 'PROJECT_CONTRACT_INVALID' });
});

test('starts a declared command with selected Node, environment and HTTP readiness', async t => {
  const args = await setup(t);
  args.idleMs = 6000;
  const selectedNode = path.join(args.sessionRoot, process.platform === 'win32' ? 'selected-node.exe' : 'selected-node');
  await copyFile(process.execPath, selectedNode);
  if (process.platform !== 'win32') await chmod(selectedNode, 0o755);
  args.nodePath = selectedNode;
  const events = [];
  args.onEvent = event => events.push(event);
  const previousSecret = process.env.RUNNER_TEST_SECRET;
  process.env.RUNNER_TEST_SECRET = 'PRIVATE_SENTINEL';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.RUNNER_TEST_SECRET;
    else process.env.RUNNER_TEST_SECRET = previousSecret;
  });
  // The project's own printed copy of a value the Runner delivered is redacted, wherever it appears in the output.
  args.env.DELIVERED_TEST_VALUE = 'PRIVATE_SENTINEL';
  const running = await startWebServer(args);
  t.after(() => running.stop());
  await waitForFile(path.join(args.workspace, 'capture.json'));
  const capture = JSON.parse(await readFile(path.join(args.workspace, 'capture.json'), 'utf8'));
  assert.equal(capture.cwd, args.workspace);
  assert.equal(capture.execPath, selectedNode);
  assert.equal(capture.allowed, 'expected');
  assert.equal(capture.secret, undefined);
  assert.equal(capture.home, path.join(args.sessionRoot, 'tool-home'));
  assert.equal(capture.tmp, path.join(args.sessionRoot, 'tmp'));
  assert.equal(capture.polling, '1000');
  assert.deepEqual(capture.args, []);
  assert.equal(running.serverUrl, `http://localhost:${args.port}`);
  assert.equal(running.remoteUrl, `${running.serverUrl}/asset.js`);
  assert.equal(running.readiness, 'REMOTE_HTTP_READY');
  assert.equal(running.appReady, 'UNVERIFIED');
  assert.equal((await fetchLocal(running.remoteUrl)).status, 200);
  assert(events.some(event => event.type === 'output' && event.bytes > 0));
  assert(!JSON.stringify(events).includes('PRIVATE_SENTINEL'));
  assert.equal((await running.stop()).status, 'STOPPED');
  const diskLogs = await readFile(path.join(args.sessionRoot, 'events.jsonl'), 'utf8');
  assert(!diskLogs.includes('PRIVATE_SENTINEL'));
  const store = createLogStore({ sessionRoot: args.sessionRoot, sessionId: path.basename(args.sessionRoot) });
  const persisted = await store.query({ channel: 'build' });
  // Every line the project prints is kept, grouped into blocks; nothing is replaced by a byte count.
  const output = persisted.filter(event => event.code === 'MFE_BUILD_DIAGNOSTIC');
  assert.ok(output.length >= 1);
  assert(output.every(event => event.lines.length >= 1 && event.source === 'Servidor do projeto'));
  assert(persisted.every(event => !event.message.includes('PRIVATE_SENTINEL')));
  await store.close();
  assert.equal((await running.stop()).status, 'STOPPED');
  await assertPortReleased(args.port);
});

test('redacts a diagnostic secret split across independent stdout chunks', async t => {
  const args = await setup(t, { mode: 'SPLIT_OUTPUT' });
  args.env.FRAGMENTED_TEST_VALUE = 'PIECED_SECRET_SENTINEL';
  const running = await startWebServer(args);
  t.after(() => running.stop());
  await waitForFile(path.join(args.workspace, 'split-output-done'));
  assert.equal((await running.stop()).status, 'STOPPED');
  const diskLogs = await readFile(path.join(args.sessionRoot, 'events.jsonl'), 'utf8');
  assert.doesNotMatch(diskLogs, /PIECED_|SECRET_SENTINEL/);
  const store = createLogStore({ sessionRoot: args.sessionRoot, sessionId: path.basename(args.sessionRoot) });
  const events = await store.query({ channel: 'build' });
  assert(events.some(event => event.code === 'MFE_BUILD_DIAGNOSTIC' &&
    event.lines.some(line => line.includes('[redigido]'))));
  await store.close();
});

test('null Angular configuration omits stage suffix and uses manifest remote artifact', async t => {
  const args = await setup(t);
  delete args.command;
  args.stage = 'prod';
  args.manifest.provides.entryArtifact = 'remoteEntry.mjs';
  args.env.FAKE_ARTIFACT = 'remoteEntry.mjs';
  const running = await startWebServer(args);
  t.after(() => running.stop());
  await waitForFile(path.join(args.workspace, 'capture.json'));
  const capture = JSON.parse(await readFile(path.join(args.workspace, 'capture.json'), 'utf8'));
  assert.equal(capture.args[1], 'sample-app:serve');
  assert(running.remoteUrl.endsWith('/3.4.5-beta.2/remoteEntry.mjs'));
  await running.stop();
});

test('stops Angular when redacted output metadata cannot be persisted', async t => {
  const args = await setup(t);
  await mkdir(path.join(args.sessionRoot, 'events.jsonl'));
  const outcome = await startWebServer(args).then(
    running => running.completed,
    error => error,
  );
  if (outcome instanceof Error) assert.equal(outcome.code, 'MFE_START_FAILED');
  else {
    assert.equal(outcome.status, 'FAILED');
    assert.equal(outcome.reason, 'MFE_LOG_WRITE_FAILED');
  }
  await assertPortReleased(args.port);
});

test('refuses an occupied port without disturbing its owner', async t => {
  const args = await setup(t);
  const existing = http.createServer((_req, res) => { res.writeHead(200); res.end('OTHER_OWNER'); });
  await new Promise(resolve => existing.listen(args.port, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => existing.close(resolve)));
  await assert.rejects(startWebServer(args), { code: 'PORT_UNAVAILABLE' });
  assert.equal(await (await fetch(`http://127.0.0.1:${args.port}`)).text(), 'OTHER_OWNER');
});

test('não atribui à sessão uma resposta de outro processo após a liberação da porta', { skip: process.platform === 'win32' }, async t => {
  const args = await setup(t, { mode: 'HANG' });
  const starting = startWebServer(args);
  starting.catch(() => {});
  await waitForFile(path.join(args.workspace, 'hanging-ready'));
  const existing = http.createServer((_req, res) => res.end('export const foreign = true;'));
  await new Promise((resolve, reject) => { existing.once('error', reject); existing.listen(args.port, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => existing.close(resolve)));
  await assert.rejects(starting, { code: 'PORT_OWNER_MISMATCH' });
  assert.equal(await (await fetch(`http://127.0.0.1:${args.port}/health`)).text(), 'export const foreign = true;');
});

test('takes over a valid Runner port reservation before starting Angular', async t => {
  const args = await setup(t);
  const reservation = await reserveLoopbackPort();
  t.after(() => reservation.release());
  args.port = reservation.port;
  args.portReservation = reservation;
  const running = await startWebServer(args);
  t.after(() => running.stop());
  assert.equal(running.port, reservation.port);
  assert.equal((await fetchLocal(running.remoteUrl)).status, 200);
  await running.stop();
  await assertPortReleased(reservation.port);
});

test('rejects an invalid port reservation without touching the bound port', async t => {
  const args = await setup(t);
  const reservation = await reserveLoopbackPort();
  t.after(() => reservation.release());
  args.port = reservation.port;
  args.portReservation = { ...reservation, host: '0.0.0.0' };
  await assert.rejects(startWebServer(args), { code: 'PORT_RESERVATION_INVALID' });
  const occupied = await new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', error => resolve(error.code === 'EADDRINUSE'));
    probe.listen(reservation.port, '127.0.0.1', () => {
      probe.close();
      resolve(false);
    });
  });
  assert.equal(occupied, true);
});

test('stopping a session also terminates its descendant process group', async t => {
  const args = await setup(t, { mode: 'TREE' });
  const running = await startWebServer(args);
  t.after(() => running.stop());
  await waitForFile(path.join(args.workspace, 'grandchild-ready'));
  await running.stop();
  await waitForFile(path.join(args.workspace, 'grandchild-stopped'));
  await assertPortReleased(args.port);
});

test('AbortSignal cancels startup and releases the owned port', async t => {
  const args = await setup(t, { mode: 'NO_REMOTE' });
  const controller = new AbortController();
  args.signal = controller.signal;
  const starting = startWebServer(args);
  setTimeout(() => controller.abort(), 180);
  await assert.rejects(starting, { name: 'AbortError' });
  await assertPortReleased(args.port);
});

test('nonzero Angular startup exit fails and cleans up', async t => {
  const args = await setup(t, { mode: 'EXIT' });
  await assert.rejects(startWebServer(args), { code: 'MFE_START_FAILED' });
  await assertPortReleased(args.port);
});

test('missing readiness endpoint times out and stops the command', async t => {
  const args = await setup(t, { mode: 'NO_REMOTE' });
  args.idleMs = 400;
  await assert.rejects(startWebServer(args), { code: 'MFE_HTTP_TIMEOUT' });
  await assertPortReleased(args.port);
});

test('a prontidão tem teto total: mesmo com prazo de silêncio longo, estoura no teto', async t => {
  const args = await setup(t, { mode: 'NO_REMOTE' });
  args.idleMs = 60000;
  args.ceilingMs = 500;
  const since = Date.now();
  await assert.rejects(startWebServer(args), { code: 'MFE_HTTP_TIMEOUT' });
  assert.ok(Date.now() - since < 10000);
  await assertPortReleased(args.port);
});

test('o build que não compila encerra na hora com a causa, sem esperar o tempo limite', async t => {
  const args = await setup(t, { mode: 'COMPILE_ERROR' });
  args.idleMs = 60000;
  const since = Date.now();
  await assert.rejects(startWebServer(args), { code: 'MFE_BUILD_FAILED' });
  assert.ok(Date.now() - since < 10000);
  await assertPortReleased(args.port);
});

test('HTTP 200 with an HTML fallback does not count as a module federation remote', async t => {
  for (const mode of ['HTML', 'HTML_SPLIT']) {
    const args = await setup(t, { mode });
    delete args.command;
    args.idleMs = 350;
    await assert.rejects(startWebServer(args), { code: 'MFE_HTTP_TIMEOUT' });
    await assertPortReleased(args.port);
  }
});

test('com command e outputPath, só fica pronto quando a saída responde com o artefato (não o HTML do app)', async t => {
  const args = await setup(t, { mode: 'HTML' });
  args.idleMs = 600;
  await assert.rejects(startWebServer(args), { code: 'MFE_HTTP_TIMEOUT' });
  await assertPortReleased(args.port);
});

test('outputPath com dot-segments é recusado antes de iniciar o processo', async t => {
  for (const outputPath of ['/../x.js', '/a/./b.js', '/%2e%2e/x.js', 'sem-barra.js']) {
    const args = await setup(t);
    args.outputPath = outputPath;
    await assert.rejects(startWebServer(args), { code: 'COMMAND_INVALID' });
  }
});

test('guardian cleans its Angular process tree when the supervising process crashes', async t => {
  const args = await setup(t, { mode: 'TREE' });
  const supervisorFile = path.join(args.sessionRoot, 'supervisor.mjs');
  const adapterUrl = new URL('../../../../src/contexts/build/infrastructure/web-server/process/start-web-server.mjs', import.meta.url).href;
  await writeFile(supervisorFile, `import { writeFile } from 'node:fs/promises';
import { startWebServer } from ${JSON.stringify(adapterUrl)};
const process = await startWebServer(${JSON.stringify(args)});
await writeFile(${JSON.stringify(path.join(args.sessionRoot, 'supervisor-ready'))}, 'yes');
await process.completed;`);
  const supervisor = spawn(process.execPath, [supervisorFile], { cwd: args.sessionRoot, shell: false, stdio: 'ignore' });
  t.after(() => { if (supervisor.exitCode === null) supervisor.kill('SIGKILL'); });
  await waitForFile(path.join(args.sessionRoot, 'supervisor-ready'));
  await waitForFile(path.join(args.workspace, 'grandchild-ready'));
  supervisor.kill('SIGKILL');
  await new Promise(resolve => supervisor.once('close', resolve));
  await waitForFile(path.join(args.workspace, 'grandchild-stopped'));
  await assertPortReleased(args.port);
});

test('rejects unowned workspace and protected environment without running code', async t => {
  const args = await setup(t);
  const foreign = await fixture(t);
  await assert.rejects(startWebServer({ ...args, workspace: foreign }), { code: 'RUNNER_OWNERSHIP_REQUIRED' });
  await assert.rejects(startWebServer({ ...args, env: { HOME: foreign } }), { code: 'CONFIG_INVALID' });
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'NODE_TLS_REJECT_UNAUTHORIZED']) {
    await assert.rejects(startWebServer({ ...args, env: { [key]: 'unsafe' } }), { code: 'CONFIG_INVALID' });
  }
  await assertPortReleased(args.port);
});

test('não executa CLI vinculada a outra sessão mesmo dentro do dataDir', async t => {
  const args = await setup(t);
  const foreign = await fixture(t);
  const script = path.join(foreign, 'ng.js'); await writeFile(script, fakeAngular);
  const cli = path.join(args.workspace, 'node_modules/@angular/cli/bin/ng.js');
  await rm(cli); await symlink(script, cli);
  await assert.rejects(startWebServer(args), { code: 'RUNNER_OWNERSHIP_REQUIRED' });
});

test('source checkout stays read-only; only the staged workspace receives runtime artifacts', async t => {
  const args = await setup(t);
  const source = await fixture(t);
  const original = path.join(source, 'package.json');
  await writeFile(original, '{"version":"9.9.9","name":"original"}');
  const before = await readFile(original);
  const running = await startWebServer(args);
  t.after(() => running.stop());
  await running.stop();
  assert.deepEqual(await readFile(original), before);
  assert.equal((await readFile(path.join(args.workspace, 'package.json'), 'utf8')).includes('3.4.5'), true);
});

test('startup exit records the exit code in the session log and the error', async t => {
  const args = await setup(t, { mode: 'EXIT' });
  const error = await startWebServer(args).catch(failure => failure);
  assert.equal(error.code, 'MFE_START_FAILED');
  assert.equal(error.details.exitCode, 9);
  const log = await readFile(path.join(args.sessionRoot, 'events.jsonl'), 'utf8');
  assert.match(log, /código 9[^\n]*MFE_PROCESS_EXIT/);
});

test('startup exit carries the last diagnostic lines into the session log', async t => {
  const args = await setup(t, { mode: 'EXIT_ERROR' });
  await startWebServer(args).catch(() => {});
  const log = await readFile(path.join(args.sessionRoot, 'events.jsonl'), 'utf8');
  assert.match(log, /Últimas linhas:[^\n]*EADDRINUSE[^\n]*MFE_PROCESS_EXIT/);
});
