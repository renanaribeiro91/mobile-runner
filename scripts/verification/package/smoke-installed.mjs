// macOS installed-artifact smoke through renderer CDP. No Node inspector, registry or consumer builds.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile, access, realpath } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { dataDir } from '../../../src/shared/files/paths/paths.mjs';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';
import { fileHash } from '../../../src/shared/files/content/file-hash.mjs';
import { labels as L } from '../../videos/lib/scene/labels.mjs';
import { cloneDemoProject, makeTemp } from '../../videos/lib/environment/env.mjs';
import { exec } from '../../../src/shared/process/execution/child/child.mjs';
import { callRunner } from '../session/call-runner.mjs';

const failure = code => Object.assign(new Error(code), { code });
async function bounded(promise, ms, code) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(failure(code)), ms); })]); }
  finally { clearTimeout(timer); }
}

if (process.platform !== 'darwin' || process.argv.length !== 3 || !process.argv[2].endsWith('.app')) throw failure('SMOKE_ARGUMENT_INVALID');
const appPath = await realpath(process.argv[2]);
await mkdir(path.join(dataDir, 'evidence', 'installed'), { recursive: true, mode: 0o700 });
const root = await realpath(await mkdtemp(path.join(dataDir, 'evidence', 'installed', 'smoke-')));
const report = { appPath, result: 'FAILED', vpnValidation: 'DEFERRED_BY_OWNER', startedAt: new Date().toISOString() };
let child, closed, browser, requestedClose = false, traceTimer;
let trace = Promise.resolve();
const log = createWriteStream(path.join(root, 'process.log'), { mode: 0o600 });
try {
  await exec(await resolveBinary('codesign'), ['--verify', '--deep', '--strict', appPath], { timeout: 60000 });
  report.codesign = 'VERIFIED_LOCAL_SIGNATURE';
  report.asarSha256 = await fileHash(path.join(appPath, 'Contents/Resources/app.asar'));
  const { stdout } = await exec(await resolveBinary('plutil'), ['-extract', 'CFBundleExecutable', 'raw', path.join(appPath, 'Contents/Info.plist')]);
  const binary = await resolveBinary(stdout.trim(), { extraDirs: [path.join(appPath, 'Contents/MacOS')], env: { PATH: '' } });
  const architecture = (await exec(await resolveBinary('lipo'), ['-archs', binary])).stdout.trim();
  report.architecture = architecture;
  // A first x64 launch on Apple Silicon includes Rosetta translation before Chromium starts.
  const translated = process.arch === 'arm64' && architecture === 'x86_64';
  const startupTimeout = translated ? 120000 : 15000;
  const forbiddenCore = path.join(root, 'forbidden-core.cjs');
  const forbiddenOptions = path.join(root, 'forbidden-options.cjs');
  await writeFile(forbiddenCore, 'require("node:fs").writeFileSync(require("node:path").join(process.env.MR_DATA_DIR,"core-override-ran"),"bad");');
  await writeFile(forbiddenOptions, 'require("node:fs").writeFileSync(require("node:path").join(process.env.MR_DATA_DIR,"node-options-ran"),"bad");');
  let resolveEndpoint, rejectEndpoint;
  const endpoint = new Promise((resolve, reject) => { resolveEndpoint = resolve; rejectEndpoint = reject; });
  child = spawn(binary, ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--inspect=0'], {
    shell: false, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, MR_DATA_DIR: root, MR_CORE_ENTRY: forbiddenCore,
      VITE_DEV_SERVER_URL: 'http://127.0.0.1:1', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: `--require=${forbiddenOptions}` },
  });
  const launchStarted = Date.now();
  report.pid = child.pid;
  closed = new Promise(resolve => child.once('close', (code, signal) => {
    resolve({ code, signal }); rejectEndpoint(failure('SMOKE_EXIT_BEFORE_CDP'));
  }));
  child.once('error', () => rejectEndpoint(failure('SMOKE_NOT_STARTED')));
  if (translated) traceTimer = setTimeout(() => {
    trace = (async () => {
      try {
        const sample = await resolveBinary('sample');
        await exec(sample, [String(child.pid), '5', '-file', path.join(root, 'startup.sample.txt')], { timeout: 15000 });
        report.startupSample = 'startup.sample.txt';
      } catch { report.startupSample = 'UNAVAILABLE'; }
    })();
  }, 10000);
  let tail = '', nodeInspector = false;
  child.stdout.on('data', bytes => log.write(bytes));
  child.stderr.on('data', bytes => {
    log.write(bytes);
    tail = (tail + bytes.toString('utf8')).slice(-8192);
    if (/Debugger listening on/.test(tail)) nodeInspector = true;
    const url = tail.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/)?.[1];
    if (url) resolveEndpoint(url);
  });
  browser = await chromium.connectOverCDP(await bounded(endpoint, startupTimeout, 'SMOKE_CDP_TIMEOUT'));
  clearTimeout(traceTimer);
  report.cdpStartupMs = Date.now() - launchStarted;
  const page = browser.contexts()[0].pages()[0];
  await page.getByRole('heading', { name: L.nav.newSession, level: 1 }).waitFor({ timeout: 15000 });
  report.controlsReadyMs = Date.now() - launchStarted;
  const call = callRunner(page);
  if (await page.evaluate(() => typeof process) !== 'undefined') throw failure('SMOKE_RENDERER_NODE_ENABLED');
  const repositories = await call('catalog.list', {});
  if (!Array.isArray(repositories)) throw failure('SMOKE_CORE_INVALID');
  report.coreReadyMs = Date.now() - launchStarted;
  report.core = 'REAL_CORE_IPC_VERIFIED';
  report.screens = [];
  for (const [label, name] of [[L.nav.settings, 'settings'], [L.nav.projects, 'projects'], [L.nav.newSession, 'new-session'], [L.nav.sessions, 'sessions']]) {
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: label, exact: true }).click();
    await page.getByRole('heading', { name: label, level: 1 }).waitFor();
    await page.screenshot({ path: path.join(root, `${name}.png`) });
    report.screens.push(name);
  }
  const projectDir = process.env.MR_E2E_PROJECT_DIR ?? await cloneDemoProject(await makeTemp('smoke'));
  const added = await call('catalog.add', { path: projectDir });
  const registered = (await call('catalog.list', {})).find(item => item.id === added.id);
  if (!registered) throw failure('SMOKE_CATALOG_INVALID');
  const intent = { repositoryId: added.id, stage: Object.keys(registered.manifest.stages)[0], platform: 'web', variant: '' };
  const plan = await call('session.plan', intent);
  if (plan.status !== 'READY') {
    report.blockers = (plan.items ?? []).filter(item => item.status === 'blocked').map(item => ({ id: item.id, code: item.code, message: String(item.message).slice(0, 200) }));
    throw failure('SMOKE_PLAN_BLOCKED');
  }
  const { id: sessionId } = await call('session.start', { intent, planDigest: plan.planDigest });
  const waitSession = async (accept, timeoutMs, code) => {
    for (const end = Date.now() + timeoutMs; Date.now() < end; await delay(2000)) {
      const session = (await call('session.list', {})).find(item => item.id === sessionId);
      if (session && accept(session)) return session;
      if (['FAILED', 'STOPPED'].includes(session?.state) && !accept(session)) {
        report.failure = { state: session.state, readiness: session.readiness, reason: session.reason, log: await call('logs.query', { sessionId, limit: 20 }).catch(error => String(error.message).slice(0, 200)) };
        throw failure('SMOKE_SESSION_FAILED');
      }
    }
    throw failure(code);
  };
  const ready = await waitSession(session => session.state === 'APP_READY' && session.appReady === 'VERIFIED', 15 * 60000, 'SMOKE_SESSION_TIMEOUT');
  report.session = { state: ready.state, readiness: ready.readiness, appReady: ready.appReady };
  await call('session.stop', { sessionId });
  await waitSession(session => session.state === 'STOPPED', 60000, 'SMOKE_SESSION_STOP_TIMEOUT');
  report.session.stopped = true;
  for (const name of ['core-override-ran', 'node-options-ran']) {
    try { await access(path.join(root, name)); throw failure('SMOKE_OVERRIDE_EXECUTED'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (nodeInspector) throw failure('SMOKE_NODE_INSPECTOR_ENABLED');
  report.overrideProtection = 'CORE_VITE_NODE_OPTIONS_RUN_AS_NODE_INSPECT_REFUSED';
  await access(path.join(root, 'electron/sessions'));
  report.chromiumDataInsideDataDir = true;
  report.result = 'LOCAL_SMOKE_PASS';
  await page.evaluate(() => window.close());
  requestedClose = true;
} catch (error) {
  report.error = /^[A-Z][A-Z0-9_]{2,100}$/.test(error.code ?? '') ? error.code : 'SMOKE_FAILED';
} finally {
  clearTimeout(traceTimer);
  await trace;
  if (child) {
    if (requestedClose && child.exitCode === null && child.signalCode === null) {
      try { await bounded(closed, 10000, 'SMOKE_GRACEFUL_CLOSE_TIMEOUT'); }
      catch { report.result = 'FAILED'; report.error = 'SMOKE_GRACEFUL_CLOSE_TIMEOUT'; }
    }
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    try { report.exit = await bounded(closed, 15000, 'SMOKE_CLOSE_TIMEOUT'); }
    catch { child.kill('SIGKILL'); report.result = 'FAILED'; report.error = 'SMOKE_CLOSE_TIMEOUT'; }
  }
  if (report.result === 'LOCAL_SMOKE_PASS' && report.exit?.code !== 0) {
    report.result = 'FAILED'; report.error = 'SMOKE_SHUTDOWN_FAILED';
  }
  try { if (browser) await browser.close(); } catch { /* Child teardown already owns browser shutdown. */ }
  log.end();
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(root, 'report.json'), JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ result: report.result, error: report.error, evidence: path.join(root, 'report.json') }));
  if (report.result !== 'LOCAL_SMOKE_PASS') process.exitCode = 1;
}
