// Real Electron/IPC proof of a native session, its live screen in the Runner window and a recording;
// with a remote repository, its local web build is loaded inside the device through Live Reload.
// MR_E2E_STAGE=<stage> node scripts/verification/e2e-real-native.mjs <hostRepoId> <android|ios> <device> [variant] [remoteRepoId]
// Evidence stays in dataDir; source checkouts are never written.
import { _electron as electron } from '@playwright/test';
import { execFile } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { dataDir } from '../../src/shared/files/paths.mjs';
import { labels as L } from '../videos/lib/labels.mjs';
import { androidTool } from '../../src/contexts/toolchain/infrastructure/android/android-sdk.mjs';

const exec = promisify(execFile);
const [hostId, platform, device, variant = '', remoteId = ''] = process.argv.slice(2);
const stage = process.env.MR_E2E_STAGE;
if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(hostId ?? '') || (remoteId && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(remoteId)) || !/^[a-z][a-z0-9-]{0,30}$/.test(stage ?? '') || ['web', 'android', 'ios', 'default'].includes(stage) || !['android', 'ios'].includes(platform) || !device) throw new Error('E3_ARGUMENT_INVALID');
await mkdir(dataDir, { recursive: true, mode: 0o700 });
const out = path.join(dataDir, `e2e-native-${hostId}-${platform}-${Date.now()}`);
const log = (...values) => console.log(new Date().toISOString().slice(11, 19), ...values);
const report = { hostId, platform, device, remoteId, startedAt: new Date().toISOString(), result: 'FAILED' };
const owned = [];
let app;
try {
  app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir } });
  const page = await app.firstWindow();
  const consoleErrors = [];
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300)); });
  page.on('pageerror', error => consoleErrors.push(String(error.message).slice(0, 300)));
  report.consoleErrors = consoleErrors;
  await page.evaluate(() => { window.__screenEvents = {}; window.__sessionEvents = []; window.runner.on(message => { if (message.event?.startsWith('session.')) window.__sessionEvents.push([Date.now(), message.event, message.payload?.state, message.payload?.appStatus]); if (message.event === 'device.screen') { const kind = message.payload?.kind; window.__screenEvents[kind] = (window.__screenEvents[kind] ?? 0) + 1; } }); });
  const call = (channel, payload) => page.evaluate(([c, p]) => window.runner.invoke(c, p), [channel, payload]);
  const session = async id => (await call('session.list', {})).find(item => item.id === id);
  async function run(intent, ready, timeoutMs) {
    const plan = await call('session.plan', intent);
    log(intent.repositoryId, 'plan', plan.status);
    if (plan.status !== 'READY') throw Object.assign(new Error('PREFLIGHT_BLOCKED'), { blockers: (plan.items ?? []).filter(item => item.status === 'blocked').map(item => item.code) });
    const { id } = await call('session.start', { intent, planDigest: plan.planDigest });
    owned.push(id);
    for (const end = Date.now() + timeoutMs; Date.now() < end; await delay(3000)) {
      const state = await session(id).catch(() => undefined); // a busy machine can time out one poll; the session itself keeps going
      if (ready(state)) return state;
      if (['FAILED', 'STOPPED'].includes(state?.state)) throw Object.assign(new Error(state.reason ?? 'SESSION_FAILED'), { state });
    }
    throw new Error('SESSION_TIMEOUT');
  }
  const refs = Object.fromEntries((process.env.MR_E2E_REFS ?? '').split(',').filter(Boolean).map(pair => {
    const at = pair.indexOf('=');
    if (at < 1 || !pair.slice(at + 1).trim()) throw new Error('MR_E2E_REFS_INVALID');
    return [pair.slice(0, at).trim(), pair.slice(at + 1).trim()];
  }));
  const remote = remoteId ? await run({ repositoryId: remoteId, stage, platform: 'web', variant: '', ...(refs[remoteId] ? { sourceMode: 'ref', ref: refs[remoteId] } : {}) },
    state => state?.state === 'RUNNING' && Boolean(state.remoteUrl), 15 * 60000) : null;
  report.remoteUrl = remote?.remoteUrl;
  const started = Date.now();
  const host = await run({ repositoryId: hostId, stage, platform, variant, device, ...(remote ? { links: [remoteId] } : {}),
    // E2E_REF=<git ref> runs the app with its code built in (no Live Reload); default is the editable working copy.
    ...(refs[hostId] || process.env.E2E_REF ? { sourceMode: 'ref', ref: refs[hostId] || process.env.E2E_REF } : { sourceMode: 'local' }) },
    state => state?.state === 'RUNNING' && state.readiness === 'APP_LAUNCHED', 45 * 60000);
  report.host = { seconds: Math.round((Date.now() - started) / 1000), readiness: host.readiness, live: host.live, deviceRequests: host.deviceRequests, remoteRequests: host.remoteRequests, artifact: host.artifact?.sha256 };
  if (platform === 'android') {
    await delay(60000); // first screen of the app: the Angular load over the session route
    // The public session carries the device name only: the serial comes from adb.
    const adb = await androidTool('adb');
    const serial = (await exec(adb, ['devices'])).stdout.match(/^(\S+)\s+device$/m)?.[1];
    if (!serial) throw new Error('DEVICE_ID_MISSING');
    const { stdout } = await exec(adb, ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
    await writeFile(`${out}-device.png`, stdout, { mode: 0o600 });
    report.deviceScreenshot = `${out}-device.png`;
  }
  if (host.screen) {
    // The live screen as the user sees it: Sessions page, device panel, touch and a short recording.
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: L.nav.sessions, exact: true }).click();
    const screen = page.getByTestId('device-screen');
    const liveStarted = Date.now();
    // A physical iPhone has no command-line capture: its panel offers the macOS mirroring instead.
    if (host.screen === 'mirror') {
      // Simulador mostra "Ver aqui"; o iPhone físico, "Ver o iPhone aqui".
      await page.getByRole('toolbar', { name: /^Controles do (simulador|iPhone)$/ }).getByRole('button', { name: /^(Ver aqui|Ver o iPhone aqui)$/ }).waitFor({ timeout: 30000 });
      report.screen = { mode: 'mirror', panelMs: Date.now() - liveStarted };
      await page.screenshot({ path: `${out}-window.png` });
      report.windowScreenshot = `${out}-window.png`;
    } else await page.locator('.device-head .badge[data-tone="ok"]').waitFor({ timeout: 30000 })
      .catch(async error => {
        report.screenEvents = await page.evaluate(() => window.__screenEvents).catch(() => null);
        // biome-ignore lint/performance/useDomNodeTextContent: texto visível, como o usuário lê (innerText do Playwright)
        report.screenPanel = await page.locator('.device-panel').innerText().catch(() => 'AUSENTE');
        report.streamProbe = await call('device.stream', { sessionId: owned.at(-1), action: 'start' }).then(() => 'OK', failure => String(failure.message).slice(0, 300));
        await page.screenshot({ path: `${out}-window.png` }).catch(() => {});
        throw error;
      });
    if (host.screen !== 'mirror') {
    // The iPhone control agent opens on demand, about half a minute after the first frame on a built machine: the canvas shows only once it is ready.
    await screen.waitFor({ state: 'visible', timeout: 5 * 60000 });
    report.screen = { mode: host.screen, firstFrameMs: Date.now() - liveStarted };
    const box = await screen.boundingBox();
    if (host.screen === 'interactive' && box) await screen.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await page.screenshot({ path: `${out}-window.png` });
    await page.locator('summary', { hasText: 'Ambiente' }).click();
    await page.getByTestId('environment-panel').waitFor({ timeout: 30000 });
    await page.waitForTimeout(4000);
    report.panel = (await page.getByTestId('environment-panel').innerText()).slice(0, 400);
    await page.screenshot({ path: `${out}-ambiente-aberto.png` });
    await page.getByTestId('environment-panel').getByRole('group', { name: 'Tema', exact: true }).getByRole('button', { name: 'Escuro' }).click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}-ambiente.png` });
    report.environment = (await page.getByRole('status').allInnerTexts()).filter(Boolean).slice(-2);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Inspecionar' }).click();
    await page.getByRole('tab', { name: 'Elementos' }).waitFor({ timeout: 60000 });
    report.logs = await page.locator('[data-testid="session-logs"], .logs').first().innerText().catch(() => '').then(text => text.length);
    await page.screenshot({ path: `${out}-inspetor.png` });
    // The inspector stays open while the app is used: touches on the screen for a minute.
    for (let step = 0; step < 4; step++) { await delay(15000); if (box) await screen.click({ position: { x: box.width * (0.2 + 0.2 * step), y: box.height * 0.85 } }); report.inspectorTouches = step + 1; report.inspectorDialog = Math.max(report.inspectorDialog ?? 0, await page.getByText('Debugging connection was closed').count()); }
    report.sessionEvents = await page.evaluate(() => window.__sessionEvents.length);
    await page.screenshot({ path: `${out}-inspetor-60s.png` });
    await page.getByRole('button', { name: 'Gravar', exact: true }).click();
    await delay(4000);
    await page.getByRole('button', { name: /^Parar gravação/ }).click();
    const saved = await page.getByText(/^Gravação salva: /).textContent({ timeout: 30000 });
    const file = path.join(dataDir, 'recordings', saved.replace('Gravação salva: ', '').trim());
    report.recording = { file, bytes: (await stat(file)).size };
    await page.screenshot({ path: `${out}-window.png` });
    report.windowScreenshot = `${out}-window.png`;
    }
  }
  report.result = 'APP_LAUNCHED_LIVE';
} catch (error) {
  await app?.firstWindow().then(page => page.screenshot({ path: `${out}-failure.png` })).catch(() => {});
  report.error = /^[A-Z][A-Z0-9_]{2,100}$/.test(error.message) ? error.message : 'E3_FAILED';
  if (report.error === 'E3_FAILED') report.detail = String(error.message).slice(0, 300);
  if (error.blockers) report.blockers = error.blockers;
} finally {
  try {
    if (app) {
      const page = await app.firstWindow();
      for (const id of owned.reverse()) await page.evaluate(sessionId => window.runner.invoke('session.stop', { sessionId }), id).catch(() => {});
      await app.close();
    }
  } catch { report.cleanup = 'FAILED'; }
  report.finishedAt = new Date().toISOString();
  await writeFile(`${out}.json`, JSON.stringify(report, null, 2), { mode: 0o600 });
  log('resultado', report.result, report.error ?? '', `${out}.json`);
  if (report.result === 'FAILED') process.exitCode = 1;
}
