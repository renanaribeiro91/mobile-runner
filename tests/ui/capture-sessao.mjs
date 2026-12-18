// Screenshots of the open Session screen (physical iPhone with Live Reload, and browser) in light and dark, plus the log stream cost.
// Usage: node tests/ui/capture-sessao.mjs [shots|perf] [outputDir]   (needs `npm run build` first)
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const mode = process.argv[2] ?? 'shots';
const output = path.resolve(process.argv[3] ?? path.join(repo, '.godmode/runs/sessao'));
const { _electron: electron } = createRequire(path.join(repo, 'package.json'))('@playwright/test');
const WIDTH = 270, HEIGHT = 585;

function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const at = y * (WIDTH * 3 + 1);
    for (let x = 0; x < WIDTH; x++) { rows[at + 1 + x * 3] = 40 + (x * 90) / WIDTH; rows[at + 2 + x * 3] = 90 + (y * 100) / HEIGHT; rows[at + 3 + x * 3] = 200 - (y * 80) / HEIGHT; }
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const RATE = Number(process.env.LOG_RATE ?? 300);
const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'const born = Date.now(); const rate = data.rate;',
  'const id = n => n.toString(36).padStart(9, "0") + "-00";',
  'const channels = ["ios", "console", "http", "build", "runner"];',
  'const recorded = process.env.MR_TEST_EVENTS ? readFileSync(process.env.MR_TEST_EVENTS, "utf8").trim().split("\\n").map(line => JSON.parse(line)) : null;',
  'const make = (sessionId, n) => recorded ? { ...recorded[n % recorded.length], id: id(n), sessionId, ts: new Date(born + n).toISOString() } : makeSynthetic(sessionId, n);',
  'const makeSynthetic = (sessionId, n) => { const channel = channels[n % 5]; const ts = new Date(born + n).toISOString();',
  '  if (channel === "http") return { id: id(n), sessionId, ts, channel, severity: "info", message: `GET 200 /api/items/${n} · ${n % 90} ms`, detail: { method: "GET", host: "api.example.com", status: 200 } };',
  '  if (n % 40 === 0) return { id: id(n), sessionId, ts, channel: "build", severity: "warn", code: "MFE_BUILD_DIAGNOSTIC", source: "Servidor do projeto", message: ["Aviso do compilador", "  arquivo-" + n + ".ts", "  segunda linha"].join("\\n"), lines: ["Aviso do compilador", "  arquivo-" + n + ".ts", "  segunda linha"] };',
  '  if (channel === "console" && n % 10 === 1) return { id: id(n), sessionId, ts, channel, severity: "info", message: `native Plugin.call (#${n})`, detail: { group: { path: [`native Plugin.call (#${n})`], collapsed: true, start: true } } };',
  '  if (channel === "console" && n % 10 === 6) return { id: id(n), sessionId, ts, channel, severity: "info", message: `{ resultado: ${n} }`, detail: { group: { path: [`native Plugin.call (#${n - 5})`] } } };',
  '  return { id: id(n), sessionId, ts, channel, severity: "info", message: `evento ${n} do aparelho com texto de tamanho realista para a linha` }; };',
  'if (rate) setInterval(() => process.parentPort.postMessage({ event: "logs.appended", payload: { sessionId: data.sessions[0].id } }), 500);',
  'process.parentPort.on("message", ({ data: { id: rid, channel, payload } }) => {',
  '  if (process.env.MR_TEST_CALLS) appendFileSync(process.env.MR_TEST_CALLS, Date.now() + " " + channel + "\\n");',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [{ id: "loja", manifest: { displayName: "loja-app", stages: { dsv: { label: "Desenvolvimento" } } } }];',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "device.capabilities") result = data.capabilities ?? { state: "ready" };',
  '  else if (channel === "logs.query") {',
  '    if (process.env.MR_TEST_COUNT) appendFileSync(process.env.MR_TEST_COUNT, "1");',
  '    const total = rate ? 1200 + Math.floor((Date.now() - born) * rate / 1000) : data.logs.length;',
  '    if (!rate) result = payload.since ? [] : data.logs; else { const after = payload.since ? parseInt(payload.since, 36) + 1 : Math.max(0, total - payload.limit);',
  '      result = []; for (let n = after; n < total && result.length < payload.limit; n++) result.push(make(payload.sessionId, n)); }',
  '  } else if (channel === "device.stream" && payload.action === "start") {',
  '    const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  '    if (process.env.MR_TEST_H264) { const video = readFileSync(process.env.MR_TEST_H264); const size = Math.ceil(video.length / 400); let at = 0;',
  '      setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); setInterval(() => { const part = video.subarray(at, at + size); send({ kind: "h264", data: process.env.MR_TEST_H264_MODE === "view" ? part : new Uint8Array(part) }); at = (at + size) % video.length; }, 33); }, 100); }',
  '    else setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); const frame = () => send({ kind: "image", data: Buffer.from(data.png, "base64") }); frame(); if (rate) setInterval(frame, 66); }, 100);',
  '  }',
  '  process.parentPort.postMessage({ id: rid, ok: true, result });',
  '});',
].join('\n');

const at = i => `2026-12-03T15:43:${String(i % 60).padStart(2, '0')}.000Z`;
const ev = (sessionId, i, channel, severity, message, extra = {}) => ({ id: `${i.toString(36).padStart(9, '0')}-00`, sessionId, ts: at(i), channel, severity, message, ...extra });
const common = { repositoryId: 'loja', stage: 'dsv', createdAt: new Date(Date.now() - 12 * 60000).toISOString() };
const ID = { ios: '22222222-2222-4222-8222-222222222222', web: '44444444-4444-4444-8444-444444444444' };
const blockLines = ['Variáveis ausentes:', '  • API_URL', '  • FEATURE_FLAGS', 'Ação recomendada:', '  1. Preencha em Projetos, Variáveis'];
const logs = id => [
  ev(id, 1, 'runner', 'info', 'Copiando a versão do código', { code: 'PHASE_STAGE_SOURCE' }), ev(id, 2, 'runner', 'info', 'Executando: npm start', { code: 'PHASE_SERVER' }),
  ev(id, 3, 'build', 'warn', blockLines.join('\n'), { code: 'MFE_BUILD_DIAGNOSTIC', lines: blockLines, source: 'Servidor do projeto', count: 2 }),
  ev(id, 4, 'build', 'info', 'Compiled successfully', { code: 'MFE_BUILD_DIAGNOSTIC', lines: ['Compiled successfully'], source: 'Servidor do projeto' }),
  ev(id, 5, 'runner', 'info', 'Aberto no aparelho'), ev(id, 6, 'console', 'info', 'Angular is running in development mode.'),
  ev(id, 7, 'http', 'info', 'GET 200 https://api.example.com/items · 84 ms', { detail: { method: 'GET', host: 'api.example.com', status: 200 } }),
  ev(id, 8, 'console', 'warn', 'Deprecated API usage detected.'),
];
const scenarios = {
  'ios-fisico': { sessions: [{ ...common, id: ID.ios, state: 'APP_READY', platform: 'ios', device: 'iPhone Reneco', deviceOs: 'iOS 27.2.1', screen: 'interactive', readiness: 'APP_LAUNCHED', liveReload: { state: 'ACTIVE' }, deviceRequests: 14, appWarnings: 2,
    commit: { branch: 'feat/checkout-redesign', message: 'Ajusta o resumo do pedido para telas pequenas' } }], logs: { [ID.ios]: logs(ID.ios) },
    capabilities: { state: 'blocked', code: 'IOS_DEVICE_USB_REQUIRED' } },
  web: { sessions: [{ ...common, id: ID.web, state: 'APP_READY', platform: 'web', readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200, liveReload: { state: 'ACTIVE' },
    commit: { branch: 'feat/checkout-redesign', message: 'Ajusta o resumo do pedido para telas pequenas' } }], logs: { [ID.web]: logs(ID.web) } },
};

const ID3 = { android: '55555555-5555-4555-8555-555555555555', stopped: '66666666-6666-4666-8666-666666666666' };
scenarios.lista = { sessions: [
  { ...scenarios.web.sessions[0], createdAt: new Date(Date.now() - 3 * 3600000 - 12 * 60000).toISOString() },
  { ...common, id: ID.ios, state: 'RUNNING', platform: 'ios', device: 'iPhone Reneco', readiness: 'APP_LAUNCHED', liveReload: { state: 'ACTIVE' } },
  { ...common, id: ID3.android, state: 'FAILED', platform: 'android', device: 'Pixel 8', reason: 'APP_CRASHED', createdAt: new Date(Date.now() - 26 * 3600000).toISOString() },
  { ...common, id: ID3.stopped, state: 'STOPPED', platform: 'web', stage: 'dsv', createdAt: new Date(Date.now() - 50 * 3600000).toISOString() },
], logs: { [ID.web]: logs(ID.web) } };

await mkdir(output, { recursive: true });
const png = phonePng().toString('base64');

async function launch(name, data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-sessao-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  await writeFile(path.join(dataDir, 'fixture.json'), JSON.stringify({ ...data, logs: data.logs[data.sessions[0].id], width: WIDTH, height: HEIGHT, png, rate: mode === 'perf' || mode === 'abas' || mode === 'volta' ? RATE : 0 }));
  const app = await electron.launch({ args: ['.'], cwd: repo, env: { ...process.env, MR_DATA_DIR: dataDir, ...(process.env.REAL_CORE ? {} : { MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs') }), MR_TEST_FIXTURE: path.join(dataDir, 'fixture.json'), MR_TEST_CALLS: path.join(dataDir, 'calls.txt'), MR_TEST_COUNT: path.join(dataDir, 'queries.txt') } });
  const page = await app.firstWindow();
  page.on('pageerror', error => console.error('PAGEERROR', name, error.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('navigation').getByRole('button', { name: 'Sessões', exact: true }).click();
  if (!process.env.REAL_CORE) await page.getByTestId('session-space').waitFor();
  return { app, page, dataDir, close: async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

if (mode === 'tamanho') {
  const run = await launch('tamanho', scenarios.web);
  try {
    const { page } = run;
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await page.getByTestId('viewport-bar').getByLabel('Aparelho').selectOption('iphone-17');
    await page.waitForTimeout(400);
    for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const width of [1280, 420]) {
        await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(output, `tamanho-${theme}-${width}.png`), fullPage: true });
      }
    }
  } finally { await run.close(); }
} else if (mode === 'lista') {
  const run = await launch('lista', scenarios.lista);
  try {
    const { page } = run;
    await page.waitForTimeout(1500);
    await page.locator('#session-pick').selectOption({ label: 'Todas as sessões' }).catch(() => undefined);
    await page.waitForTimeout(500);
    for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const width of [1280, 420]) {
        await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(output, `lista-${theme}-${width}.png`), fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId('session-card').nth(1).click(); await page.getByTestId('log-view').waitFor({ timeout: 8000 }); await page.waitForTimeout(1500);
    for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      await page.getByTestId('log-view').locator('.log-line').filter({ hasText: 'Angular' }).click();
      await page.waitForTimeout(300);
      await page.locator('.logs-panel').screenshot({ path: path.join(output, `lista-${theme}-log-info-aberto.png`) });
      await page.getByTestId('log-view').locator('.log-line').filter({ hasText: 'Angular' }).click();
    }
  } finally { await run.close(); }
} else if (mode === 'telas') {
  const run = await launch('telas', scenarios['ios-fisico']);
  try {
    const { page } = run;
    for (const [id, name] of [['new', 'Nova sessão'], ['sessions', 'Sessões'], ['repos', 'Projetos'], ['agents', 'Agentes'], ['doctor', 'Ajustes'], ['help', 'Ajuda']]) {
      await page.getByRole('navigation').getByRole('button', { name, exact: id !== 'doctor' }).click();
      await page.waitForTimeout(id === 'agents' ? 4000 : 1200);
      for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
        await page.getByRole('button', { name: button }).click(); await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(output, `tela-${id}-${theme}.png`), fullPage: true });
      }
    }
  } finally { await run.close(); }
} else if (mode === 'abas') {
  // Trocar de aba com 1000 linhas nos logs: tempo até a aba responder, tarefas longas, leituras com a aba oculta e se as linhas voltam.
  const run = await launch('abas', scenarios.web);
  try {
    const { page } = run;
    const queries = async () => (await readFile(path.join(run.dataDir, 'queries.txt'), 'utf8').catch(() => '')).length;
    await page.getByTestId('log-view').waitFor({ timeout: 10000 }); await page.waitForTimeout(3000);
    await page.evaluate(() => { window.__long = []; new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__long.push(entry.duration); }).observe({ entryTypes: ['longtask'] }); });
    const state = () => page.evaluate(() => { const view = document.querySelector('[data-testid=log-view]'); return { rows: document.querySelectorAll('.log-row').length, scrollHeight: view?.scrollHeight ?? 0, clientHeight: view?.clientHeight ?? 0, visible: Boolean(view && view.offsetParent) }; });
    const before = await state();
    const tab = name => page.getByRole('tab', { name, exact: true });
    const click = async name => { const started = Date.now(); await tab(name).click(); return Date.now() - started; };
    const switchMs = [];
    const hiddenFrom = await queries();
    for (let round = 0; round < 3; round++) {
      switchMs.push(['Inspetor', await click('Inspetor')]); await page.waitForTimeout(1200);
      switchMs.push(['Aparelho e rede', await click('Aparelho e rede')]); await page.waitForTimeout(600);
      if (round === 0) await page.waitForTimeout(6000);
      const back = Date.now(); await tab('Logs').click(); await page.getByTestId('log-view').locator('.log-row').first().waitFor({ timeout: 5000 }).catch(() => undefined);
      switchMs.push(['Logs', Date.now() - back]);
      await page.waitForTimeout(400);
    }
    const hiddenQueries = hiddenFrom;
    const after = await state();
    const scroll = await page.evaluate(() => new Promise(resolve => { const view = document.querySelector('[data-testid=log-view]'); let frames = 0, worst = 0, last = performance.now(); const start = last; let top = 0;
      const step = now => { frames++; worst = Math.max(worst, now - last); last = now; top += 40; view.scrollTop = top % Math.max(1, view.scrollHeight - view.clientHeight); if (now - start < 2000) requestAnimationFrame(step); else resolve({ fps: Math.round(frames * 1000 / (now - start)), worstFrameMs: Math.round(worst) }); };
      requestAnimationFrame(step); }));
    const long = await page.evaluate(() => window.__long);
    console.log(JSON.stringify({ before, after, switchMs, scroll, longTasks: long.length, longTaskMaxMs: Math.round(Math.max(0, ...long)), queriesBeforeSwitching: hiddenQueries, queriesAtEnd: await queries() }));
    // Leituras com a aba oculta: 6 s fora dos Logs.
    const client = await page.context().newCDPSession(page); await client.send('Performance.enable');
    const metrics = async () => Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(item => [item.name, item.value]));
    await tab('Aparelho e rede').click(); await page.waitForTimeout(500); const a = await queries(); const m1 = await metrics(); await page.waitForTimeout(8000); const b = await queries(); const m2 = await metrics();
    console.log(JSON.stringify({ queriesWhileLogsHiddenFor8s: b - a, cpuPercentWhileHidden: +(((m2.TaskDuration - m1.TaskDuration) / 8) * 100).toFixed(1), scriptPercentWhileHidden: +(((m2.ScriptDuration - m1.ScriptDuration) / 8) * 100).toFixed(1), layoutPercentWhileHidden: +(((m2.LayoutDuration - m1.LayoutDuration) / 8) * 100).toFixed(1) }));
  } finally { await run.close(); }
} else if (mode === 'volta') {
  // Sessão aberta com logs e espelho correndo; a janela some e volta (minimizada, ou só perdendo e ganhando o foco): conta o que o núcleo recebe e o que a tela trava na volta.
  const run = await launch('volta', scenarios['ios-fisico']);
  try {
    const { page, app } = run;
    await page.getByTestId('device-screen').waitFor({ timeout: 10000 });
    await page.evaluate(() => { window.__long = []; new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__long.push(Math.round(entry.duration)); }).observe({ entryTypes: ['longtask'] }); });
    await page.waitForTimeout(3000);
    const calls = async () => (await readFile(path.join(run.dataDir, 'calls.txt'), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(line => line.split(' ')[1]);
    const stamps = async () => (await readFile(path.join(run.dataDir, 'calls.txt'), 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(line => line.split(' ')).filter(([, name]) => name === 'logs.query').map(([at]) => Number(at));
    const count = list => list.reduce((out, name) => ({ ...out, [name]: (out[name] ?? 0) + 1 }), {});
    const lag = () => page.evaluate(() => new Promise(resolve => { const t = performance.now(); setTimeout(() => resolve(Math.round(performance.now() - t)), 0); }));
    const cases = [['alt-tab 5s (foco)', async () => { await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await page.waitForTimeout(5000); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); }],
      ['minimizada 10s', async () => { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize()); await page.waitForTimeout(10000); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore()); }]];
    for (const [name, away] of cases) {
      const before = (await calls()).length; const longBefore = (await page.evaluate(() => window.__long)).length;
      await away();
      const back = Date.now();
      const firstFrame = await page.evaluate(() => new Promise(resolve => { const canvas = document.querySelector('[data-testid=device-screen]') ?? document.querySelector('canvas'); const t = performance.now(); let last = canvas?.toDataURL?.().length; const poll = () => { if (performance.now() - t > 5000) return resolve(null); requestAnimationFrame(() => (canvas?.toDataURL?.().length !== last ? resolve(Math.round(performance.now() - t)) : poll())); }; poll(); }));
      await page.waitForTimeout(3000);
      const after = (await calls()).slice(before);
      const long = (await page.evaluate(() => window.__long)).slice(longBefore);
      const queryTimes = (await stamps()).filter(at => at >= back); console.log('logs.query at (ms after return):', queryTimes.slice(0, 16).map(at => at - back).join(' '));
      console.log(JSON.stringify({ case: name, callsAfterReturnIn3s: after.length, byChannel: count(after), mainThreadReplyMs: await lag(), longTasksAfterReturn: long, msUntilNewPicture: firstFrame }));
    }
  } finally { await run.close(); }
} else if (mode === 'shots') {
  for (const [name, data] of Object.entries(scenarios)) {
    const run = await launch(name, data);
    try {
      const { page } = run;
      if (data.sessions[0].screen) await page.getByTestId('device-screen').waitFor({ timeout: 10000 });
      await page.waitForTimeout(2500);
      for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
        await page.getByRole('button', { name: button }).click();
        for (const [width, height] of [[1440, 900], [820, 900]]) {
          await page.setViewportSize({ width, height }); await page.mouse.move(width - 5, height - 5); await page.waitForTimeout(350);
          await page.screenshot({ path: path.join(output, `${name}-${theme}-${width}.png`) });
        }
        await page.setViewportSize({ width: 420, height: 900 }); await page.waitForTimeout(350);
        await page.screenshot({ path: path.join(output, `${name}-${theme}-420.png`), fullPage: true });
        await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(250);
        const panel = page.locator('.logs-panel'); const view = page.getByTestId('log-view');
        await panel.screenshot({ path: path.join(output, `${name}-${theme}-logs.png`) });
        await view.locator('.log-line').filter({ hasText: 'Servidor' }).click().catch(() => undefined);
        await panel.screenshot({ path: path.join(output, `${name}-${theme}-logs-bloco-aberto.png`) });
        await page.getByRole('searchbox', { name: 'Buscar nos logs' }).fill('Angular');
        await page.waitForTimeout(250);
        await panel.screenshot({ path: path.join(output, `${name}-${theme}-logs-busca.png`) });
        await page.getByRole('searchbox', { name: 'Buscar nos logs' }).fill('');
      }
    } finally { await run.close(); }
  }
} else {
  const run = await launch('perf', scenarios['ios-fisico']);
  try {
    const { page } = run;
    await page.getByTestId('device-screen').waitFor({ timeout: 10000 });
    const firstRows = await page.evaluate(() => performance.now());
    const client = await page.context().newCDPSession(page);
    await client.send('Performance.enable');
    await page.evaluate(() => { window.__long = []; new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__long.push(entry.duration); }).observe({ entryTypes: ['longtask'] }); });
    await page.waitForTimeout(4000);
    const metrics = async () => Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(item => [item.name, item.value]));
    const before = await metrics(); const WINDOW = 20000; await page.waitForTimeout(WINDOW); const after = await metrics();
    const long = await page.evaluate(() => window.__long);
    const rows = await page.evaluate(() => document.querySelectorAll('.log-row').length);
    const lastLine = await page.evaluate(() => [...document.querySelectorAll('.log-row')].at(-1)?.textContent ?? '');
    const pct = key => +(((after[key] - before[key]) / (WINDOW / 1000)) * 100).toFixed(1);
    console.log(JSON.stringify({ firstRowsMsSinceLoad: Math.round(firstRows), eventsPerSecond: RATE, windowSeconds: WINDOW / 1000, scriptCpuPercent: pct('ScriptDuration'), layoutCpuPercent: pct('LayoutDuration'), styleCpuPercent: pct('RecalcStyleDuration'), taskCpuPercent: pct('TaskDuration'),
      longTasks: long.length, longTaskMaxMs: Math.round(Math.max(0, ...long)), longTaskTotalMs: Math.round(long.reduce((a, b) => a + b, 0)), renderedRows: rows, lastLine, domNodes: Math.round(after.Nodes) }));
  } finally { await run.close(); }
}
