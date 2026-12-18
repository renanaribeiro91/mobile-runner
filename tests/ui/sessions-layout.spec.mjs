import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const WEB = '44444444-4444-4444-8444-444444444444';
const WIDTH = 270, HEIGHT = 585;

/** A phone-shaped picture the fake device streams: a gradient with a bar on top, so the proportions are visible in captures. */
function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const at = y * (WIDTH * 3 + 1);
    for (let x = 0; x < WIDTH; x++) {
      const bar = y < 48;
      rows[at + 1 + x * 3] = bar ? 16 : 40 + (x * 90) / WIDTH;
      rows[at + 2 + x * 3] = bar ? 120 : 90 + (y * 100) / HEIGHT;
      rows[at + 3 + x * 3] = bar ? 100 : 200 - (y * 80) / HEIGHT;
    }
  }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const fakeCore = [
  'import { readFileSync, watchFile } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  // The real core tells the window when a session wrote logs; here a change of the fixture is that write.
  'watchFile(process.env.MR_TEST_FIXTURE, { interval: 100 }, () => { for (const session of fixture().sessions ?? []) process.parentPort.postMessage({ event: "logs.appended", payload: { sessionId: session.id } }); });',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  try {',
  '    const data = fixture();',
  '    let result = {};',
  '    if (channel === "catalog.list") result = [];',
  '    else if (channel === "settings.get") result = {};',
  '    else if (channel === "session.list") result = data.sessions;',
  '    else if (channel === "logs.query" && data.failLogs) throw new Error("CORE_FAILURE");',
  '    else if (channel === "logs.query") {',
  '      const matches = (data.logs[payload.sessionId] ?? []).map((item, index) => ({ id: String(index).padStart(9, "0") + "-0", ...item })).filter(item => (!payload.channel || item.channel === payload.channel) && (!payload.since || item.id > payload.since));',
  '      result = payload.since ? matches.slice(0, payload.limit) : matches.slice(-payload.limit);',
  '    }',
  '    else if (channel === "device.stream" && payload.action === "start") {',
  '      const send = payload => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...payload } });',
  '      setTimeout(() => { send({ sessionId: payload.sessionId, kind: "meta", width: data.width, height: data.height, interactive: true });',
  '        send({ sessionId: payload.sessionId, kind: "image", data: Buffer.from(data.png, "base64") }); }, 100);',
  '    } else if (channel === "session.stop") result = { ...data.sessions[0], state: "STOPPED" };',
  '    else if (channel === "recording.check" && data.diskLow) throw new Error("DISK_SPACE_CRITICAL");',
  '    process.parentPort.postMessage({ id, ok: true, result });',
  '  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.message } }); }',
  '});',
].join('\n');

const log = (sessionId, message, channel = 'runner', severity = 'info', index = 0) => ({ sessionId, ts: `2026-11-28T10:00:${String(index).padStart(2, '0')}.000Z`, channel, severity, message });
const now = Date.now();
const fixture = (extra = 0) => ({
  width: WIDTH, height: HEIGHT, png: phonePng().toString('base64'),
  sessions: [
    { id: ANDROID, repositoryId: 'banco', state: 'APP_READY', appStatus: 'OPEN', stage: 'dsv', platform: 'android', createdAt: new Date(now - 12 * 60000).toISOString(), device: 'Pixel 7 (mobile-runner-36)', screen: 'interactive', emulator: true, readiness: 'APP_LAUNCHED' },
    { id: WEB, repositoryId: 'banco', state: 'RUNNING', stage: 'hml', platform: 'web', createdAt: new Date(now - 3600000).toISOString(), serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' },
    ...Array.from({ length: extra }, (_, index) => ({ id: `55555555-5555-4555-8555-55555555555${index}`, repositoryId: 'banco', state: 'RUNNING', stage: 'hml', platform: 'web',
      createdAt: new Date(now - (2 + index) * 3600000).toISOString(), serverUrl: `http://127.0.0.1:430${index}`, readiness: 'HTTP_READY' })),
  ],
  logs: {
    [ANDROID]: [log(ANDROID, 'Copiando a versão do código', 'runner', 'info', 1), log(ANDROID, 'Aberto no aparelho', 'runner', 'info', 2), log(ANDROID, 'Console do app pronto', 'console', 'info', 3)],
    [WEB]: [log(WEB, 'Servidor pronto', 'runner', 'info', 1)],
  },
});

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-layout-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json');
  await writeFile(fixtureFile, JSON.stringify(data));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'),
    MR_TEST_FIXTURE: fixtureFile, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  return { page, setFixture: next => writeFile(fixtureFile, JSON.stringify(next)), close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

const SHOTS = process.env.SHOTS; // "antes" or "depois": writes the comparison captures
async function shoot(page, name) {
  if (!SHOTS) return;
  const dir = '.godmode/runs/fechamento/ux-dia-a-dia';
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/sessoes-${SHOTS}-${name}.png` });
}

const overflow = page => page.evaluate(() => Math.max(document.scrollingElement.scrollHeight - innerHeight, (document.querySelector('main')?.scrollHeight ?? 0) - (document.querySelector('main')?.clientHeight ?? 0)));
const box = locator => locator.evaluate(node => { const { left, top, right, bottom, width, height } = node.getBoundingClientRect(); return { left, top, right, bottom, width, height }; });

test('Sessões: a sessão no cabeçalho, o aparelho junto da tela dele e a observação em abas; cada ação uma vez; aparelho com a proporção dele ao lado dos logs (acima em 360 px) e logs que não encolhem', async () => {
  test.setTimeout(90000);
  const runner = await start(fixture());
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.waitForTimeout(500);
    // O cabeçalho é da sessão (Parar); Capturar e Gravar são do aparelho e moram junto da tela dele; Logs, Inspetor, Aparelho e rede e Desempenho são abas. Cada ação aparece uma vez.
    const bar = page.getByRole('toolbar', { name: 'Ações da sessão' });
    await expect(bar.getByRole('button', { name: /Parar/ })).toBeVisible();
    await expect(bar.getByLabel('Mais ações')).toBeVisible();
    for (const name of ['Capturar', 'Gravar', 'Aparelho e rede', 'Inspecionar']) await expect(bar.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
    const deviceBar = page.getByRole('toolbar', { name: 'Ações do aparelho' });
    for (const name of ['Capturar', 'Gravar']) await expect(deviceBar.getByRole('button', { name: new RegExp(name) })).toBeVisible();
    for (const name of ['Capturar', 'Gravar']) await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toHaveCount(1);
    await expect(page.getByRole('tablist', { name: 'O que observar na sessão' }).getByRole('tab')).toHaveText(['Logs', 'Inspetor', 'Aparelho e rede', 'Desempenho']);
    await expect(page.getByTestId('session-stop')).toHaveCount(1);
    // Com uma sessão aberta, a lista sai do caminho: um seletor compacto na barra troca de sessão.
    await expect(page.getByLabel('Sessões em andamento')).toHaveCount(0);
    const picker = page.getByLabel('Sessão', { exact: true });
    await expect(picker).toHaveValue(ANDROID);
    await expect(picker.locator('option')).toHaveText([/Android · Em execução/, /Navegador · Em execução/, 'Todas as sessões']);
    // Telas largas: aparelho ao lado dos logs, na proporção do aparelho, ocupando a altura do painel; a página não rola.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);
    const frame = page.locator('.device-frame'), logs = page.locator('.logs-panel');
    const device = await box(frame), panel = await box(logs), screen = await box(page.getByTestId('device-screen'));
    expect(device.right).toBeLessThanOrEqual(panel.left);
    expect(Math.abs(screen.width / screen.height - WIDTH / HEIGHT)).toBeLessThan(0.01);
    const devicePanel = await box(page.locator('.device-panel'));
    expect(Math.abs(devicePanel.height - (await box(page.locator('.session-observe'))).height)).toBeLessThan(2);
    // The address bar above the work area takes ~41 px: the screen keeps at least 430 px at 1280x800.
    expect(device.height).toBeGreaterThanOrEqual(430);
    // Teclas logo abaixo da tela, centradas com ela; a tela ocupa o resto da altura.
    const tools = await box(page.locator('.device-tools'));
    expect(Math.abs((tools.left + tools.right) / 2 - (device.left + device.right) / 2)).toBeLessThanOrEqual(1);
    expect(tools.top).toBeGreaterThanOrEqual(device.bottom);
    expect(device.height).toBeGreaterThan(devicePanel.height - (await box(page.locator('.device-head'))).height - tools.height - 24);
    // Cabeçalho do aparelho na mesma linha das abas.
    const head = await box(page.locator('.device-head')), tabs = await box(page.getByRole('tablist', { name: 'O que observar na sessão' }));
    expect(Math.abs(head.top - tabs.top)).toBeLessThanOrEqual(2);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    // Poucos logs: o painel mantém a altura (3 linhas não o encolhem).
    expect(panel.height).toBeGreaterThan(300);
    // Janela estreita: aparelho acima dos logs, sem rolagem horizontal.
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(300);
    const narrowDevice = await box(frame), narrowLogs = await box(logs);
    expect(narrowDevice.bottom).toBeLessThanOrEqual(narrowLogs.top);
    expect(narrowLogs.height).toBeGreaterThan(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    // Acessibilidade da tela.
    await page.addScriptTag({ path: path.resolve('node_modules/axe-core/axe.min.js') });
    const violations = await page.evaluate(async () => {
      const results = await window.axe.run(document.querySelector('section[aria-labelledby="sessions-title"]'));
      return results.violations.map(item => ({ id: item.id, targets: item.nodes.map(node => node.target) }));
    });
    expect(violations).toEqual([]);
  } finally { await runner.close(); }
});

test('Sessões: ações com a mesma altura, Parar sempre à vista e no mesmo lugar ao trocar de aba, e sem rolagem horizontal em 1440, 820 e 420 px', async () => {
  test.setTimeout(120000);
  const runner = await start(fixture());
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    for (const [width, height] of [[1440, 900], [820, 900], [420, 900]]) {
      await page.setViewportSize({ width, height });
      const heights = () => page.locator('.session-actions button:visible').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().height)));
      await expect.poll(async () => new Set(await heights()).size, { message: `${width}: alturas das ações` }).toBe(1);
      expect(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth), `${width}: rolagem horizontal`).toBeLessThanOrEqual(0);
      const stop = page.getByTestId('session-stop');
      // Where Parar sits on the page (the page may scroll to the tab that was clicked).
      const onPage = () => stop.evaluate(node => { const { left, top, right } = node.getBoundingClientRect(); return { left, top: top + scrollY, right }; });
      const placed = await onPage();
      expect(placed.left).toBeGreaterThanOrEqual(0);
      expect(placed.right).toBeLessThanOrEqual(width);
      for (const tab of ['Aparelho e rede', 'Desempenho', 'Inspetor', 'Logs']) {
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await page.waitForTimeout(150);
        const now = await onPage();
        expect([now.left, now.top], `${width}: Parar mudou de lugar na aba ${tab}`).toEqual([placed.left, placed.top]);
        expect(await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth), `${width}/${tab}: rolagem horizontal`).toBeLessThanOrEqual(0);
      }
    }
  } finally { await runner.close(); }
});

test('Sessões: uma consulta de logs que falha não vira alerta; três seguidas mostram um aviso calmo e o primeiro acerto o tira', async () => {
  test.setTimeout(60000);
  const data = fixture();
  const runner = await start(data);
  const view = runner.page.getByTestId('log-view');
  const status = runner.page.getByRole('status').filter({ hasText: 'Sem resposta do Runner' });
  try {
    await expect(view).toContainText('Aberto no aparelho');
    await runner.setFixture({ ...data, failLogs: true });
    await runner.page.waitForTimeout(3000);
    await expect(status).toHaveCount(0);
    await expect(runner.page.getByRole('alert')).toHaveCount(0);
    await expect(status).toBeVisible({ timeout: 15000 });
    await expect(runner.page.getByRole('alert')).toHaveCount(0);
    await expect(view).toContainText('Aberto no aparelho');
    await runner.setFixture(data);
    await expect(status).toHaveCount(0, { timeout: 10000 });
  } finally { await runner.close(); }
});

test('Sessões: cada etapa vira um bloco com nome e duração, e notas diferentes de "ainda trabalhando" continuam todas visíveis', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const phase = (message, index, code) => ({ ...log(ANDROID, message, 'runner', 'info', index), code });
  data.logs[ANDROID] = [phase('Copiando a versão do código 2762e8079d para uma pasta isolada.', 1, 'PHASE_STAGE_SOURCE'), phase('Copiando a versão do código 2762e8079d para uma pasta isolada levou 0.9 s.', 2, 'PHASE_TIMING'),
    phase('Dependências com Node 20.19.6 já estavam guardadas: nada a instalar.', 3, 'PHASE_DEPENDENCIES'), phase('Dependências com Node 20.19.6 já estavam guardadas: nada a instalar levou 0.0 s.', 3, 'PHASE_TIMING'),
    log(ANDROID, 'Servidor trabalhando… (1 KB de saída, sem erro ou aviso)', 'build', 'info', 5), log(ANDROID, 'Servidor trabalhando… (2 KB de saída, sem erro ou aviso)', 'build', 'info', 6)];
  const runner = await start(data);
  const view = runner.page.getByTestId('log-view');
  try {
    await expect(view.getByRole('button', { name: /Copiar o código/ })).toContainText('0,9 s');
    await expect(view.getByRole('button', { name: /Copiar o código/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(view.locator('.log-step', { hasText: 'Dependências' })).toHaveAttribute('aria-expanded', 'false');
    await expect(view).not.toContainText('já estavam guardadas: nada a instalar.');
    await view.locator('.log-step', { hasText: 'Dependências' }).click();
    await expect(view).toContainText('já estavam guardadas: nada a instalar.');
    await expect(view).toContainText('1 KB de saída');
    await expect(view).toContainText('2 KB de saída');
    await expect(view).not.toContainText('levou 0.0 s');
    await expect(view.locator('.log-step', { hasText: 'Dependências' })).toContainText('0,0 s');
  } finally { await runner.close(); }
});

test('Sessões: com 60 sessões anteriores a lista aparece inteira depois de Mostrar mais, sem rolagem interna', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions = Array.from({ length: 60 }, (_, index) => ({ id: `66666666-6666-4666-8666-${String(index).padStart(12, '0')}`, repositoryId: 'banco', state: 'STOPPED', stage: 'dsv', platform: 'web',
    createdAt: new Date(now - (index + 1) * 3600000).toISOString() }));
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    const list = page.locator('.session-history .session-list');
    await expect(list.getByTestId('session-card')).toHaveCount(50);
    await page.getByRole('button', { name: /Mostrar mais 10 de 10/ }).click();
    await expect(list.getByTestId('session-card')).toHaveCount(60);
    await expect(list.getByTestId('session-card').last()).toBeAttached();
    const { overflowY, scroll, client } = await list.evaluate(node => ({ overflowY: getComputedStyle(node).overflowY, scroll: node.scrollHeight, client: node.clientHeight }));
    expect(overflowY).toBe('visible');
    expect(scroll).toBe(client);
  } finally { await runner.close(); }
});

test('Sessões: Em execução de app num aparelho só vale com o app aberto, e o Live Reload mostra o estado que o núcleo calculou', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const id = index => `66666666-6666-4666-8666-66666666666${index}`;
  const variants = [
    { state: 'RUNNING', readiness: 'ARTIFACT_READY' },
    { state: 'RUNNING', readiness: 'APP_LAUNCHED' },
    { state: 'RUNNING', readiness: 'APP_LAUNCHED', appStatus: 'OPEN' },
    { state: 'RUNNING', readiness: 'APP_LAUNCHED', appStatus: 'CLOSED' },
    { state: 'RUNNING', appStatus: 'OPEN', liveReload: { state: 'FAILED', code: 'DEVICE_ROUTE_EXPIRED', action: 'restart' } },
    { state: 'RUNNING', appStatus: 'OPEN', liveReload: { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_NO_ROUTE' } },
    { state: 'RUNNING', appStatus: 'OPEN', sourceMode: 'ref', ref: 'main', liveReload: { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' } },
    { state: 'RUNNING', appStatus: 'OPEN', liveReload: { state: 'ACTIVE' }, deviceRequests: 2, deviceLastRequestAt: Date.now() },
  ];
  data.sessions = variants.map((fields, index) => ({ ...data.sessions[0], id: id(index), appStatus: undefined, liveReload: undefined, ...fields }));
  const runner = await start(data);
  const { page } = runner;
  const picker = page.getByLabel('Sessão', { exact: true });
  try {
    await expect(picker).toBeVisible();
    await expect(picker.locator('option')).toHaveText([/Android · App gerado/, /Android · Abrindo o app/, /Android · Em execução/, /Android · App fechado/, /Android · Em execução/, /Android · Em execução/, /Android · Em execução/, /Android · Em execução/, 'Todas as sessões']);
    await picker.selectOption(id(4));
    const failed = page.getByTestId('live-reload-failed');
    await expect(failed).toContainText('O acesso do aparelho ao app expirou');
    await expect(failed.getByRole('button', { name: 'Parar para iniciar de novo' })).toBeVisible();
    await expect(page.getByTestId('session-live')).toHaveCount(0);
    await picker.selectOption(id(5));
    await expect(page.getByTestId('live-reload-unavailable')).toContainText('não tem servidor web configurado');
    await expect(failed).toHaveCount(0);
    await picker.selectOption(id(6));
    await expect(page.getByText(/funciona sem o Runner/)).toBeVisible();
    await expect(page.getByTestId('live-reload-unavailable')).toHaveCount(0);
    await picker.selectOption(id(7));
    await expect(page.getByTestId('session-live')).toBeVisible();
    await expect(page.getByText('Este app precisa do Runner')).toBeVisible();
  } finally { await runner.close(); }
});

test('Sessões: avisos de build com textos diferentes nunca se juntam; Live Reload fica em destaque na barra', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[0] = { ...data.sessions[0], liveReload: { state: 'ACTIVE' }, deviceRequests: 3, deviceLastRequestAt: Date.now() };
  data.logs[ANDROID] = [...Array.from({ length: 40 }, (_, index) => log(ANDROID, `Warning: canvg/index.es.js depends on 'core-js/modules/es.${index}.js'. CommonJS or AMD dependencies can cause optimization bailouts.`, 'build', 'warn', 10 + (index % 40))),
    log(ANDROID, 'Aberto no aparelho', 'runner', 'info', 55)];
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByTestId('session-live')).toHaveText('Live Reload · conectado');
    await expect(page.getByTestId('log-view')).toContainText('Aberto no aparelho');
    await expect(page.locator('.log-count')).toHaveCount(0);
    await expect(page.getByText('avisos parecidos')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Avisos 40', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Avisos 40', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Avisos 40', exact: true })).toHaveAttribute('aria-pressed', 'true');
  } finally { await runner.close(); }
});

test('Sessões: objeto do console abre como árvore com as chaves e a pilha de chamadas', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const params = { $o: '', p: [['id', 7], ['tags', { $a: 'Array', n: 2, p: ['a', 'b'] }]] };
  data.logs[ANDROID] = [{ ...log(ANDROID, 'Track Event: { name: "click", params: { id: 7, tags: [ "a", "b" ] } }', 'console', 'info', 5),
    detail: { args: ['Track Event:', { $o: '', p: [['name', 'click'], ['params', params]] }], stack: [{ function: 'track', url: 'http://app/main.js', line: 10, column: 5 }], url: 'http://app/main.js', line: 10 } }];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.locator('.log-line').first().click();
    const tree = page.getByTestId('value-tree');
    await expect(tree).toContainText('name');
    await expect(tree).toContainText('"click"');
    await expect(tree.locator('.tree').nth(1)).toHaveJSProperty('open', true);
    await expect(tree).toContainText('tags');
    await tree.locator('.tree > summary').first().click();
    await expect(tree.getByText('"click"')).toBeHidden();
    await page.locator('.stack-trace > summary').click();
    await expect(page.locator('.stack-trace li')).toContainText('track');
  } finally { await runner.close(); }
});

test('Sessões: o selo do Live Reload só fala de aparelho quando a sessão tem aparelho', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[0] = { ...data.sessions[0], liveReload: { state: 'ACTIVE' }, deviceRequests: 0 };
  data.sessions[1] = { ...data.sessions[1], liveReload: { state: 'ACTIVE' } };
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByTestId('session-live')).toHaveText('Live Reload · aguardando');
    await page.getByLabel('Sessão', { exact: true }).selectOption(WEB);
    await expect(page.getByTestId('session-live')).toHaveText('Live Reload');
  } finally { await runner.close(); }
});

test('Sessões: o selo fica "conectado" depois do primeiro pedido do aparelho, mesmo sem pedidos novos', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[0] = { ...data.sessions[0], liveReload: { state: 'ACTIVE' }, deviceRequests: 3, deviceLastRequestAt: Date.now() - 5 * 60000 };
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByTestId('session-live')).toHaveText('Live Reload · conectado');
  } finally { await runner.close(); }
});

test('Sessões: Gravar confere o espaço antes de começar e não grava com menos de 5 GB', async () => {
  test.setTimeout(90000);
  const runner = await start({ ...fixture(), diskLow: true });
  const { page } = runner;
  try {
    const record = page.getByRole('toolbar', { name: 'Ações do aparelho' }).getByRole('button', { name: /Gravar/ });
    await expect(record).toBeEnabled();
    await record.click();
    await expect(page.getByText('O espaço em disco está abaixo de 5 GB, então a gravação não começou', { exact: false })).toBeVisible();
    await expect(record).toHaveAccessibleName('Gravar a tela');
  } finally { await runner.close(); }
});

test('Sessões: com uma sessão aberta o aparelho passa de 430 px (com as teclas embaixo e a barra do app acima) em 1280x800; "Todas as sessões" traz a lista inteira de volta', async () => {
  test.setTimeout(60000);
  const runner = await start(fixture(4));
  const { page } = runner;
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.waitForTimeout(400);
    expect((await box(page.locator('.device-frame'))).height).toBeGreaterThanOrEqual(430);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    expect((await box(page.locator('.logs-panel'))).bottom).toBeLessThanOrEqual(800);
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await expect(page.getByTestId('session-card')).toHaveCount(6);
    await page.getByTestId('session-card').nth(1).locator('.session-row').click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible();
  } finally { await runner.close(); }
});

test('Sessões: "Todas as sessões" com 60 anteriores rola sem sobrepor, nos dois temas e larguras', async () => {
  test.setTimeout(120000);
  const data = fixture();
  data.sessions.push(...Array.from({ length: 60 }, (_, index) => ({ id: `77777777-7777-4777-8777-${String(index).padStart(12, '0')}`, repositoryId: 'banco', state: 'STOPPED', stage: 'dsv', platform: 'web',
    createdAt: new Date(now - (index + 3) * 3600000).toISOString() })));
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    for (const [theme, label] of [['Tema escuro', 'escuro'], ['Tema claro', 'claro']]) {
      await page.getByRole('button', { name: theme }).click();
      for (const [width, height] of [[1280, 800], [420, 900]]) {
        await page.setViewportSize({ width, height });
        if (!await page.locator('.session-space').count()) await page.getByTestId('session-card').first().click();
        await expect(page.locator('.session-space')).toBeVisible();
        await page.waitForTimeout(300);
        expect((await box(page.locator('.session-work').first())).height).toBeGreaterThanOrEqual(470);
        await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
        const history = page.locator('.session-history');
        const more = page.getByRole('button', { name: /Mostrar mais/ });
        if (await more.count()) await more.click();
        await expect(history.getByTestId('session-card')).toHaveCount(60);
        const container = await box(page.locator('.sessions'));
        const list = await box(history.locator('.session-list'));
        expect(list.bottom).toBeLessThanOrEqual(container.bottom + 1);
        expect(await overflow(page)).toBeGreaterThan(0);
        const cards = await history.getByTestId('session-card').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()).map(({ top, bottom }) => ({ top, bottom })));
        for (let index = 1; index < cards.length; index++) expect(cards[index].top).toBeGreaterThanOrEqual(cards[index - 1].bottom - 1);
        await history.evaluate(node => node.scrollIntoView({ block: 'start' }));
        await shoot(page, `anteriores-${label}-${width}`);
        await page.evaluate(() => { document.querySelector('main')?.scrollTo(0, 0); window.scrollTo(0, 0); });
      }
    }
  } finally { await runner.close(); }
});

test('Sessões: iPhone com Branch aparece ao vivo no painel, só com a tecla Início, sem espelhamento e sem pedir a rede local', async () => {
  test.setTimeout(90000);
  const data = fixture();
  Object.assign(data.sessions[0], { platform: 'ios', screen: 'interactive', emulator: undefined, device: 'iPhone Reneco (Wi-Fi)' });
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.locator('.device-head .badge')).toHaveText('Ao vivo');
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Início' })).toBeVisible();
    await expect(page.locator('.device-tools').getByRole('button', { name: 'Voltar' })).toHaveCount(0);
    await expect(page.getByText('Ver o iPhone aqui')).toHaveCount(0);
    await expect(page.getByText('Permitir encontrar dispositivos na rede local')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Sessões: o cabeçalho do Simulador diz o tipo e a versão do aparelho', async () => {
  test.setTimeout(90000);
  const data = fixture();
  Object.assign(data.sessions[0], { platform: 'ios', screen: 'interactive', simulator: true, emulator: undefined, state: 'RUNNING', readiness: 'ARTIFACT_READY', device: 'iPhone 16 (iOS 26.5)', deviceOs: 'iOS 26.5' });
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.locator('.device-head .device-kind')).toHaveText('Simulador · iOS 26.5');
    await expect(page.locator('.device-head .device-name')).toHaveText('iPhone 16 (iOS 26.5)');
  } finally { await runner.close(); }
});

test('Sessões: iPhone ao vivo tem o cabeçalho do aparelho (nome com o tipo ao lado e o selo de conexão embaixo, na mesma margem) acima da tela, nos dois temas e larguras', async () => {
  test.setTimeout(90000);
  const data = fixture();
  Object.assign(data.sessions[0], { platform: 'ios', screen: 'interactive', emulator: undefined, readiness: 'APP_LAUNCHED', liveReload: { state: 'ACTIVE' }, deviceRequests: 74, deviceLastRequestAt: Date.now(), device: 'iPhone Reneco (Wi-Fi)', deviceOs: 'iOS 26.5' });
  const runner = await start(data);
  const { page } = runner;
  try {
    await expect(page.getByTestId('session-live')).toHaveText('Live Reload · conectado');
    await expect(page.getByTestId('session-source-note')).toHaveText('Este app precisa do Runner aberto; para usar sem ele, escolha Instalar o app.');
    // O selo do Live Reload é da sessão (cabeçalho); junto da tela do aparelho fica só o estado da imagem.
    await expect(page.locator('.device-head .badge')).toHaveCount(1);
    await expect(page.locator('.session-facts').getByTestId('session-live')).toHaveCount(1);
    await expect(page.locator('.device-head .badge[title="Imagem do aparelho"]')).toHaveText(/^(Ao vivo|Conectando…|Sem vídeo|Sem imagem)$/);
    await expect(page.getByText('App conectado')).toHaveCount(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    const pick = await page.locator('#session-pick').evaluate(node => {
      const label = node.selectedOptions[0].textContent, probe = document.createElement('span');
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(node).font}`;
      probe.textContent = label; document.body.append(probe);
      const text = probe.getBoundingClientRect().width; probe.remove();
      return { room: node.getBoundingClientRect().width - text, title: node.title === label };
    });
    expect(pick.room, 'o seletor mostra o nome inteiro da sessão').toBeGreaterThanOrEqual(20);
    expect(pick.title).toBe(true);
    await expect(page.getByTestId('session-state')).toHaveCount(0);
    for (const [theme, label] of [['Tema escuro', 'escuro'], ['Tema claro', 'claro']]) {
      await page.getByRole('button', { name: theme }).click();
      for (const [width, height] of [[1280, 800], [420, 900]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        const head = await box(page.locator('.device-head'));
        const frame = await box(page.locator('.device-frame'));
        expect(head.bottom).toBeLessThanOrEqual(frame.top + 1);
        const parts = await page.locator('.device-head .device-name, .device-head .device-kind, .device-head .badge').evaluateAll(nodes => nodes.map(node => { const { left, right, top, bottom } = node.getBoundingClientRect(); return { left, right, middle: (top + bottom) / 2, clipped: node.scrollWidth > node.clientWidth + 1 }; }));
        const [name, kind, badge] = parts;
        expect(parts).toHaveLength(3);
        expect(name.clipped).toBe(false);
        expect(kind.left).toBeGreaterThanOrEqual(name.right - 1);
        // One thin bar of two lines: the name with the kind beside it, then the image's chip on the same left edge, nothing over anything.
        expect(badge.middle).toBeGreaterThan(name.middle + 4);
        expect(Math.abs(badge.left - name.left)).toBeLessThanOrEqual(1);
        await expect(page.locator('.device-head .device-kind')).toHaveText('Aparelho físico · iOS 26.5');
        await shoot(page, `iphone-cabecalho-${label}-${width}`);
        await page.evaluate(() => { document.querySelector('main')?.scrollTo(0, 0); window.scrollTo(0, 0); });
      }
    }
  } finally { await runner.close(); }
});

test('Sessões: lista longa no console mostra 100 itens e "Mostrar mais" traz o resto', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const items = Array.from({ length: 130 }, (_, index) => `item-${index}`);
  data.logs[ANDROID] = [{ ...log(ANDROID, 'Lista longa', 'console', 'info', 5), detail: { args: ['Lista:', { $a: 'Array', n: 130, p: items }] } }];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.locator('.log-line').first().click();
    const tree = page.getByTestId('value-tree');
    await expect(tree.getByText('"item-0"')).toHaveCount(0);
    await tree.getByText('Array(130)').click();
    await expect(tree.getByText('"item-99"')).toBeVisible();
    await expect(tree.getByText('"item-100"')).toHaveCount(0);
    await tree.getByRole('button', { name: 'Mostrar mais 30 de 30' }).click();
    await expect(tree.getByText('"item-129"')).toBeVisible();
  } finally { await runner.close(); }
});

test('Sessões: sessão que falhou mostra a causa e leva direto aos erros do build', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[1] = { ...data.sessions[1], state: 'FAILED', reason: 'MFE_START_FAILED' };
  data.logs[WEB] = [log(WEB, 'Compilando o projeto', 'build', 'info', 10),
    log(WEB, "error TS2305: Module '\"../models\"' has no exported member 'Resposta'.", 'build', 'error', 20)];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Navegador' }).locator('.session-row').click();
    const failure = page.getByRole('alert').filter({ hasText: 'O servidor do projeto não ficou pronto.' });
    await expect(page.locator('.log-row')).toHaveCount(2);
    await failure.getByRole('button', { name: 'Ver erros' }).click();
    await expect(page.locator('.log-row')).toHaveCount(1);
    await expect(page.locator('.log-row')).toContainText("no exported member 'Resposta'");
  } finally { await runner.close(); }
});

test('Sessões: Ver erros vale uma vez; voltar à sessão depois mostra os logs inteiros', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[1] = { ...data.sessions[1], state: 'FAILED', reason: 'MFE_START_FAILED' };
  data.logs[WEB] = [log(WEB, 'Compilando o projeto', 'build', 'info', 10),
    log(WEB, "error TS2305: Module '\"../models\"' has no exported member 'Resposta'.", 'build', 'error', 20)];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Navegador' }).locator('.session-row').click();
    await expect(page.locator('.log-row')).toHaveCount(2);
    await page.getByRole('alert').filter({ hasText: 'O servidor do projeto não ficou pronto.' }).getByRole('button', { name: 'Ver erros' }).click();
    await expect(page.locator('.log-row')).toHaveCount(1);
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Pixel 7' }).locator('.session-row').click();
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Navegador' }).locator('.session-row').click();
    await expect(page.locator('.log-row')).toHaveCount(2);
  } finally { await runner.close(); }
});

test('Sessões: app que falhou porque o projeto ligado não subiu leva aos erros desse projeto', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.sessions[0] = { ...data.sessions[0], state: 'FAILED', reason: 'LINKED_PROVIDER_FAILED', links: [{ repositoryId: 'banco', sessionId: WEB, startedHere: true, state: 'FAILED', sourceMode: 'local' }] };
  data.sessions[1] = { ...data.sessions[1], state: 'FAILED', reason: 'MFE_BUILD_FAILED' };
  data.logs[WEB] = [log(WEB, 'Compilando o projeto', 'build', 'info', 10),
    log(WEB, "error TS2305: Module '\"../models\"' has no exported member 'Resposta'.", 'build', 'error', 20)];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Pixel 7' }).locator('.session-row').click();
    const failure = page.getByRole('alert').filter({ hasText: 'que este app usa' });
    await failure.getByRole('button', { name: 'Ver erros' }).click();
    await expect(page.locator('.log-row')).toHaveCount(1);
    await expect(page.locator('.log-row')).toContainText("no exported member 'Resposta'");
  } finally { await runner.close(); }
});

test('Sessões: um erro inesperado ao mostrar um detalhe para só a tela, com o caminho de volta, sem apagar a janela', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.logs[WEB] = [{ ...log(WEB, 'POST 500 /api/pedidos · 120 ms', 'http', 'error', 1), id: 'abc123def-1' }];
  const runner = await start(data);
  const { page } = runner;
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await page.getByTestId('session-card').filter({ hasText: 'Navegador' }).locator('.session-row').click();
    await page.locator('.log-line').filter({ hasText: /POST.*\/api\/pedidos/ }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Esta tela parou por um erro inesperado.' });
    await expect(alert).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nova sessão' })).toBeVisible();
    await alert.getByRole('button', { name: 'Recarregar a tela' }).click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible();
  } finally { await runner.close(); }
});


test('Sessões: os logs têm cabeçalho de colunas fixo e alinhado às células das linhas', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.logs[ANDROID] = [log(ANDROID, 'Compiled successfully', 'build', 'info', 1), log(ANDROID, 'Angular is running', 'console', 'info', 2)];
  const runner = await start(data);
  const view = runner.page.getByTestId('log-view');
  try {
    const head = runner.page.getByTestId('log-head');
    await expect(head).toBeVisible();
    await expect(head).toContainText('Hora');
    await expect(head).toContainText('Mensagem');
    await expect(head).toContainText('Nível');
    await expect(head).toContainText('Origem');
    expect(await head.evaluate(node => node.parentElement.contains(node) && !node.closest('[data-testid="log-view"]'))).toBe(true);
    const lefts = await view.evaluate(node => ({ head: [...document.querySelectorAll('.log-head > span')].slice(0, 4).map(item => Math.round(item.getBoundingClientRect().left)),
      row: [...node.querySelector('.log-line').children].slice(0, 4).map(item => Math.round(item.getBoundingClientRect().left)) }));
    expect(lefts.head).toEqual(lefts.row);
  } finally { await runner.close(); }
});

test('Sessões: centenas de linhas iguais viram uma só com ×900 alinhada como as outras, e as demais linhas continuam à vista', async () => {
  test.setTimeout(90000);
  const data = fixture();
  data.logs[ANDROID] = [log(ANDROID, 'Compiled successfully', 'build', 'info', 1), ...Array.from({ length: 900 }, (_, at) => log(ANDROID, 'mesma mensagem do app', 'ios', 'info', 10 + at)), log(ANDROID, 'Angular is running', 'console', 'info', 2000)];
  const runner = await start(data);
  await runner.page.setViewportSize({ width: 1700, height: 900 });
  const view = runner.page.getByTestId('log-view');
  try {
    await expect(view.locator('.log-count')).toHaveText('×900');
    await expect(view).toContainText('Compiled successfully');
    await expect(view).toContainText('Angular is running');
    const place = await view.evaluate(node => {
      const rows = [...node.querySelectorAll('.log-line')];
      const grouped = rows.find(row => row.querySelector('.log-count')), plain = rows.find(row => !row.querySelector('.log-count'));
      const box = item => item.getBoundingClientRect();
      return { messageLeft: Math.round(box(grouped.querySelector('.log-message')).left), plainLeft: Math.round(box(plain.querySelector('.log-message')).left),
        countRight: Math.round(box(grouped.querySelector('.log-count')).right), rowRight: Math.round(box(grouped).right), timeLeft: Math.round(box(grouped.querySelector('time')).left), plainTime: Math.round(box(plain.querySelector('time')).left) };
    });
    expect(place.messageLeft).toBe(place.plainLeft);
    expect(place.timeLeft).toBe(place.plainTime);
    expect(place.countRight).toBeLessThanOrEqual(place.rowRight);
    await view.locator('.log-line', { has: runner.page.locator('.log-count') }).click();
    await expect(runner.page.locator('.log-flyout .log-occurrence')).toHaveCount(100);
    await expect(runner.page.locator('.log-flyout')).toContainText('Mostrando as últimas 100 de 900');
  } finally { await runner.close(); }
});

test('Sessões: com rede nos logs o cabeçalho tem Método, Status, Duração (ms) e Tamanho alinhados às células, e Duração ordena as requisições', async () => {
  test.setTimeout(90000);
  const data = fixture();
  const request = (index, message, extra) => ({ ...log(ANDROID, message, 'http', 'info', index), detail: { method: 'GET', host: 'api.exemplo.com', status: 200, ...extra } });
  data.logs[ANDROID] = [log(ANDROID, 'Compiled successfully', 'build', 'info', 1), request(2, 'GET 200 /api/lenta · 2310 ms', { size: 1536 }), request(3, 'GET 200 /api/rapida · 12 ms', { size: 18432 }), request(4, 'GET 404 /api/media · 300 ms', { status: 404, size: 200 })];
  const runner = await start(data);
  const view = runner.page.getByTestId('log-view');
  try {
    const head = runner.page.getByTestId('log-head');
    for (const name of ['Hora', 'Nível', 'Origem', 'Método', 'Mensagem', 'Status', 'Duração (ms)', 'Tamanho']) await expect(head).toContainText(name);
    const lefts = await runner.page.evaluate(() => ({ head: [...document.querySelectorAll('.log-head > span')].map(item => Math.round(item.getBoundingClientRect().left)),
      row: [...document.querySelector('.log-line:has(.log-method)').children].map(item => Math.round(item.getBoundingClientRect().left)) }));
    expect(lefts.head).toEqual(lefts.row);
    const paths = () => view.locator('.log-line .log-text').allTextContents();
    await runner.page.getByRole('button', { name: 'Ordenar por duração (ms)' }).click();
    expect((await paths()).filter(text => text.startsWith('/api'))).toEqual(['/api/lenta', '/api/media', '/api/rapida']);
    await runner.page.getByRole('button', { name: /Ordenar por duração \(ms\)/ }).click();
    expect((await paths()).filter(text => text.startsWith('/api'))).toEqual(['/api/rapida', '/api/media', '/api/lenta']);
    await runner.page.getByRole('button', { name: /Ordenar por hora/ }).click();
    await runner.page.getByRole('button', { name: /Ordenar por hora/ }).click();
    expect((await paths())[0]).toBe('/api/media');
    for (const width of [900, 700]) {
      await runner.page.setViewportSize({ width, height: 900 });
      const overlaps = await runner.page.evaluate(() => {
        const cells = [...document.querySelectorAll('.log-head > span')].filter(cell => getComputedStyle(cell).display !== 'none').map(cell => cell.getBoundingClientRect());
        return cells.slice(1).filter((box, index) => box.left < cells[index].right - 1).length;
      });
      expect(overlaps, `cabeçalho dos logs a ${width} px`).toBe(0);
    }
  } finally { await runner.close(); }
});

test('Sessões: a lista tem cabeçalho Projeto, Versão, Código, Ambiente, Aparelho, Estado, Horário e Duração, alinhado às células de cada linha', async () => {
  test.setTimeout(90000);
  const runner = await start(fixture());
  try {
    await runner.page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await expect(runner.page.locator('.session-head').first()).toBeVisible();
    const lefts = await runner.page.evaluate(() => {
      const head = document.querySelector('.session-head');
      const row = head?.nextElementSibling?.querySelector('.session-row');
      if (!head || !row) return null;
      return { labels: [...head.children].map(item => item.textContent), head: [...head.children].map(item => Math.round(item.getBoundingClientRect().left)), row: [...row.children].map(item => Math.round(item.getBoundingClientRect().left)) };
    });
    expect(lefts?.labels).toEqual(['Projeto', 'Versão', 'Código', 'Ambiente', 'Aparelho', 'Estado', 'Horário', 'Duração']);
    // The list's own 1 px border is the only difference between a label and its cells.
    for (const [index, left] of (lefts?.head ?? []).entries()) expect(Math.abs(left - lefts.row[index])).toBeLessThanOrEqual(1);
  } finally { await runner.close(); }
});
