// The packed app is what ships, so it is what gets proven: it packs the working tree (electron-builder --dir, unsigned, in a temp folder), checks every dist/, electron/ and src/ file
// against the repository, opens the package on its own data folder, walks every screen and measures the time to the first usable screen and the memory at rest.
// Usage: node scripts/verification/package/smoke-package.mjs [--app "<Mobile Runner.app, or the unpacked folder on Linux and Windows>"] [--out <folder for screenshots>]. Never touches the installed app, its data or its sessions.
import { chromium } from '@playwright/test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PACKAGES, SCREENS } from './smoke-package.constants.mjs';
import { exec } from '../../../src/shared/process/execution/child/child.mjs';

const root = path.resolve(import.meta.dirname, '../../..');
const args = process.argv.slice(2);
const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const work = await realpath(await mkdtemp(path.join(os.tmpdir(), 'mr-package-')));
const out = option('--out');
const system = PACKAGES[process.platform];
let child;
try {
  let app = option('--app');
  if (!app) {
    const packed = spawnSync(process.execPath, [path.join(root, 'node_modules/electron-builder/cli.js'), '--dir', system.flag, '--publish', 'never', `--config.directories.output=${path.join(work, 'release')}`], { cwd: root, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }, stdio: 'inherit' });
    if (packed.status !== 0) throw new Error('electron-builder falhou');
    app = path.join(work, 'release', system.folder(process.arch));
    // macOS kills an unsigned arm64 binary at launch: the local package gets an ad-hoc signature, like the one a release carries.
    if (process.platform === 'darwin' && spawnSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' }).status !== 0) throw new Error('codesign falhou');
  }
  const parity = spawnSync(process.execPath, [path.join(root, 'scripts/release/verify-parity.mjs'), path.join(app, system.archive)], { stdio: 'inherit' });
  if (parity.status !== 0) throw new Error('o pacote difere do repositório');

  const data = path.join(work, 'data');
  await mkdir(data);
  // Three stopped sessions with 20 000 log events each, made by the app's own code, so the walk below has something to open.
  const seed = `import { rm, writeFile } from 'node:fs/promises';
    import path from 'node:path';
    import { createSession } from ${JSON.stringify(new URL('../../../src/contexts/sessions/application/store/session-store.mjs', import.meta.url).href)};
    import { newEventId } from ${JSON.stringify(new URL('../../../src/contexts/observation/infrastructure/logs/reading/log-event.mjs', import.meta.url).href)};
    for (const stage of ['dsv', 'hml', 'prd']) {
      const session = await createSession(process.env.MR_DATA_DIR);
      await rm(path.join(session.root, 'session.json'));
      await writeFile(path.join(session.root, 'state.json'), JSON.stringify({ ...session.state, schemaVersion: 2, state: 'STOPPED', repositoryId: 'travel.planner', stage, platform: 'web' }));
      const start = Date.now() - 20000 * 5;
      await writeFile(path.join(session.root, 'events.jsonl'), Array.from({ length: 20000 }, (_, n) => JSON.stringify({ id: newEventId(start + n * 5), sessionId: session.state.id, channel: n % 3 ? 'console' : 'http', severity: 'info', message: 'evento ' + n + ' ' + 'x'.repeat(120), ts: new Date(start + n * 5).toISOString() })).join('\\n') + '\\n');
    }`;
  await exec(process.execPath, ['--input-type=module', '-e', seed], { env: { ...process.env, MR_DATA_DIR: data }, maxBuffer: 1 << 26 });
  const started = Date.now();
  child = spawn(path.join(app, system.program), ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${path.join(work, 'profile')}`], { shell: false, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MR_DATA_DIR: data } });
  const endpoint = await new Promise((resolve, reject) => {
    let tail = '';
    child.once('exit', () => reject(new Error('o app fechou antes de abrir')));
    child.stderr.on('data', bytes => { tail = (tail + bytes).slice(-4096); const url = tail.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/)?.[1]; if (url) resolve(url); });
    setTimeout(() => reject(new Error('o app não abriu em 30 s')), 30000);
  });
  const browser = await chromium.connectOverCDP(endpoint);
  const page = browser.contexts()[0].pages()[0] ?? await browser.contexts()[0].waitForEvent('page');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Nova sessão', exact: true }).waitFor({ timeout: 15000 });
  const startupMs = Date.now() - started;

  const shown = [];
  for (const name of SCREENS) {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 10000 });
    shown.push(name);
    await page.waitForTimeout(1200);
    if (out) { await mkdir(out, { recursive: true }); await page.screenshot({ path: path.join(out, `pacote-${name.toLowerCase().replace(/\W+/g, '-')}.png`) }); }
  }
  if (await page.getByText('Esta tela parou por um erro inesperado').count()) throw new Error('uma tela caiu na barreira de erro');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const heapMb = async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Performance.getMetrics')).metrics.find(metric => metric.name === 'JSHeapUsedSize').value / 1048576; };
  const memory = async () => {
    if (process.platform === 'win32') return []; // shortcut: Windows has no ps, measure there when a Windows machine runs this
    const { stdout } = await exec('ps', ['-A', '-o', 'pid=,ppid=,rss=,command=']);
    const rows = stdout.trim().split('\n').map(line => { const [pid, ppid, rss, ...command] = line.trim().split(/\s+/); return { pid: Number(pid), ppid: Number(ppid), mb: Number(rss) / 1024, command: command.join(' ') }; });
    const family = new Set([child.pid]);
    for (let grew = true; grew;) { grew = false; for (const row of rows) if (family.has(row.ppid) && !family.has(row.pid)) { family.add(row.pid); grew = true; } }
    return rows.filter(row => family.has(row.pid)).map(row => ({ kind: row.command.match(/--type=([a-z-]+)/)?.[1] ?? 'main', mb: row.mb }));
  };
  const total = list => list.reduce((sum, item) => sum + item.mb, 0);
  const summarize = list => list.map(item => `${item.kind} ${item.mb.toFixed(0)}`).join(', ');
  await page.waitForTimeout(3000);
  const rest = await memory();
  const heapRest = await heapMb();

  // Thirty rounds of the list and every session's logs, measured every ten: what is opened has to be released, so the curve has to flatten.
  const curve = [];
  for (let round = 1; round <= 30; round++) {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    for (const stage of ['dsv', 'hml', 'prd']) {
      await page.locator('#session-pick').selectOption({ label: 'Todas as sessões' });
      await page.locator('.session-row', { hasText: stage }).first().click();
      await page.getByTestId('log-view').getByText('evento 19999 ').first().waitFor({ timeout: 10000 });
    }
    if (round % 10 === 0) { await page.waitForTimeout(2000); curve.push({ round, memory: await memory(), heap: await heapMb() }); }
  }
  await browser.close();
  console.log(`pacote ok: ${shown.length} telas abertas (${shown.join(', ')}); primeira tela usável em ${startupMs} ms`);
  console.log(`em repouso: ${rest.length} processos, ${total(rest).toFixed(0)} MB de RSS (${summarize(rest)}); heap da janela ${heapRest.toFixed(1)} MB`);
  for (const { round, memory: list, heap } of curve) console.log(`depois de ${round} rodadas de 3 sessões: ${total(list).toFixed(0)} MB (${summarize(list)}); heap da janela ${heap.toFixed(1)} MB`);
} finally {
  if (child) { const gone = new Promise(resolve => child.once('exit', resolve)); child.kill(); await gone; }
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
