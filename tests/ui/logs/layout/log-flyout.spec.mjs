import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const WEB = '55555555-5555-4555-8555-555555555555';
const SIDE = 128;
function png() {
  const rows = Buffer.alloc((SIDE * 3 + 1) * SIDE, 90);
  for (let y = 0; y < SIDE; y++) rows[y * (SIDE * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(SIDE, 0); header.writeUInt32BE(SIDE, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

// A throwaway core: it reads the fixture on every call, so a test changes what the window finds (logs, the session) while it runs.
const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let timer;',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, action: payload?.action }) + "\\n");',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "session.list") result = fixture().sessions;',
  '  else if (channel === "logs.query") result = fixture().logs.filter(log => !payload.since || log.id > payload.since).map(log => ({ ...log, sessionId: payload.sessionId }));',
  '  else if (channel === "session.request") result = fixture().request;',
  '  else if (channel === "device.capabilities") result = { state: "ready", liveTouch: false };',
  '  else if (channel === "device.act") result = { ok: true };',
  '  else if (channel === "recording.save") result = { file: "/tmp/gravacao.webm" };',
  '  else if (channel === "session.capture") result = { file: "/tmp/captura.png" };',
  '  else if (channel === "session.record") result = payload.action === "stop" ? { file: "/tmp/gravacao.webm" } : {};',
  '  else if (channel === "session.page") result = { url: "http://127.0.0.1:4200/", webview: true, canGoBack: false, canGoForward: false };',
  '  else if (channel === "device.stream" && payload.action === "start") {',
  '    process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "meta", width: 128, height: 128, interactive: fixture().interactive !== false } });',
  '    timer = setInterval(() => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "image", data: Buffer.from(fixture().png, "base64") } }), 100);',
  '  } else if (channel === "device.stream") clearInterval(timer);',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
  'setInterval(() => { const data = fixture(); for (const session of data.sessions) process.parentPort.postMessage({ event: "logs.appended", payload: { sessionId: session.id } }); }, 250);',
].join('\n');

const at = (second, ms = 0) => `2026-10-31T21:00:${String(second).padStart(2, '0')}.${String(ms).padStart(3, '0')}Z`;
const consoleLog = (message, second, extra = {}) => ({ id: `00000000${second}-00`, ts: at(second, 123), channel: 'console', severity: 'info', message, ...extra });
const logs = [
  consoleLog('Falha ao ler o carrinho.', 1, { severity: 'error', detail: { args: ['Falha ao ler o carrinho.', { $o: '', p: [['codigo', 500]] }] } }),
  consoleLog('native Plugin.call (#1)', 2, { detail: { group: { path: ['native Plugin.call (#1)'], collapsed: true, start: true } } }),
  consoleLog('{ resultado: 1 }', 3, { detail: { group: { path: ['native Plugin.call (#1)'] } } }),
  consoleLog('{ resultado: 2 }', 4, { detail: { group: { path: ['native Plugin.call (#1)'] } } }),
  { id: '000000005-00', ts: at(5, 7), channel: 'http', severity: 'info', message: 'GET 200 /api/itens?pagina=2 · 12 ms', detail: { method: 'GET', host: 'api.exemplo.com', status: 200, size: 2048 } },
  consoleLog('Última linha.', 6),
];
const request = { method: 'GET', url: 'https://api.exemplo.com/api/itens?pagina=2', status: 200, durationMs: 12, requestHeaders: { accept: 'application/json' }, responseHeaders: { 'content-type': 'application/json' },
  request: { kind: 'empty', size: 0 }, response: { kind: 'json', size: 12, contentType: 'application/json', text: '{"itens":[1]}' } };
const android = { id: ANDROID, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'android', createdAt: new Date().toISOString(), device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' };
const web = { id: WEB, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' };

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-organization-')));
  const calls = path.join(dataDir, 'calls.log');
  await writeFile(calls, '');
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json');
  const fixture = { png: png(), logs, request, ...data };
  await writeFile(fixtureFile, JSON.stringify(fixture));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'),
    MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1700, height: 900 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const seen = channel => readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel);
  const change = patch => writeFileSync(fixtureFile, JSON.stringify({ ...fixture, ...patch }));
  return { app, page, seen, change, errors, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}


const panel = page => page.getByRole('complementary', { name: 'Detalhe do evento' });
const row = (page, text) => page.getByTestId('log-view').locator('.log-line', { hasText: text });
const clipboard = app => app.evaluate(({ clipboard }) => clipboard.readText());

test('Logs: clicar numa linha abre o detalhe ao lado, com a linha marcada e os campos na ordem; o X e o Esc fecham', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await row(page, 'Última linha.').click();
    await expect(panel(page)).toBeVisible();
    await expect(row(page, 'Última linha.')).toHaveAttribute('data-selected', 'true');
    await expect(panel(page).locator('dt')).toContainText(['Nível', 'Hora', 'Mensagem']);
    await expect(panel(page).locator('.log-field-value').last()).toContainText('Última linha.');
    await expect(panel(page).getByText(/21:00:06|\d{2}:\d{2}:06/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Fechar detalhe' }).click();
    await expect(panel(page)).toHaveCount(0);
    await row(page, 'Última linha.').click();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await row(page, 'Última linha.').click();
    await row(page, 'Última linha.').click();
    await expect(panel(page)).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Logs: as setas trocam o evento do painel e novas linhas não o trocam sozinhas', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    // The bridge's plugin call lines show with App chosen.
    await page.getByRole('group', { name: 'Origem' }).getByRole('button', { name: /^App/ }).click();
    await row(page, 'Falha ao ler o carrinho.').click();
    await expect(panel(page).locator('.log-field-value').last()).toContainText('Falha ao ler o carrinho.');
    runner.change({ logs: [...logs, consoleLog('Chegou agora.', 9)] });
    await page.waitForTimeout(800);
    await expect(panel(page).locator('.log-field-value').last()).toContainText('Falha ao ler o carrinho.');
    await page.keyboard.press('ArrowDown');
    await expect(row(page, 'native Plugin.call')).toHaveCount(1);
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await expect(panel(page).locator('.log-field-value').last()).toContainText('Falha ao ler o carrinho.');
  } finally { await runner.close(); }
});

test('Logs: copiar um campo leva só o valor, com "Copiado" no ícone; Copiar mensagem leva a mensagem', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await row(page, 'Falha ao ler o carrinho.').click();
    const field = panel(page).locator('.log-field', { hasText: 'Mensagem' });
    await field.hover();
    await field.getByRole('button', { name: 'Copiar Mensagem' }).click();
    await expect(field.getByRole('button', { name: 'Copiar Mensagem' })).toHaveAttribute('title', 'Copiado');
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Falha ao ler o carrinho.');
    await panel(page).getByRole('button', { name: 'Copiar mensagem', exact: true }).click();
    await expect(panel(page).getByRole('button', { name: 'Copiado' })).toBeVisible();
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toContain('Falha ao ler o carrinho.');
  } finally { await runner.close(); }
});

test('Logs: a requisição mostra status, método, URL, tempo, tamanho e servidor, cabeçalhos recolhíveis e Copiar como cURL', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await row(page, '/api/itens').click();
    await expect(panel(page).locator('dt').filter({ hasText: /^(Status|Método|URL|Tempo|Tamanho|Servidor)$/ })).toHaveText(['Status', 'Método', 'URL', 'Tempo', 'Tamanho', 'Servidor']);
    await expect(panel(page).getByText('api.exemplo.com', { exact: true })).toBeVisible();
    await expect(panel(page).locator('details', { hasText: 'Cabeçalhos da resposta' })).toBeVisible();
    await panel(page).locator('[aria-haspopup="menu"]').click();
    await panel(page).getByRole('menuitem', { name: 'Copiar cURL', exact: true }).click();
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toContain("curl 'https://api.exemplo.com/api/itens?pagina=2'");
  } finally { await runner.close(); }
});

test('Logs: o grupo do console abre e fecha na lista, com a contagem, e a linha de dentro abre o painel', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await expect(page.getByTestId('log-view').locator('.log-group')).toHaveCount(0);
    await page.getByRole('group', { name: 'Origem' }).getByRole('button', { name: /^App/ }).click();
    const head = page.getByTestId('log-view').locator('.log-group');
    await expect(head).toContainText('native Plugin.call (#1)');
    await expect(head).toContainText('(2)');
    await expect(head).toHaveAttribute('aria-expanded', 'false');
    await expect(row(page, '{ resultado: 1 }')).toHaveCount(0);
    await head.click();
    await expect(row(page, '{ resultado: 1 }')).toHaveCount(1);
    await row(page, '{ resultado: 2 }').click();
    await expect(panel(page)).toContainText('native Plugin.call (#1)');
    await expect(page.getByText('console.groupEnd')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Logs: com o painel aberto o clique no aparelho continua funcionando e, em área estreita, o painel traz "Voltar à lista"', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await row(page, 'Última linha.').click();
    await expect(panel(page)).toBeVisible();
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await expect(page.getByText('Ao vivo', { exact: true })).toBeVisible();
    // Nothing from the panel lies over the device: its picture is what the pointer reaches, so a click on it goes where it always goes.
    const box = await screen.boundingBox();
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute('data-testid'), [box.x + box.width / 2, box.y + box.height / 2])).toBe('device-screen');
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.log-flyout')).position)).not.toBe('fixed');
    await expect(panel(page)).toBeVisible();
    await page.setViewportSize({ width: 560, height: 800 });
    await expect(page.getByRole('button', { name: 'Voltar à lista' })).toBeVisible();
    await page.getByRole('button', { name: 'Voltar à lista' }).click();
    await expect(panel(page)).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Logs: em área estreita, voltar do detalhe (botão ou Esc) deixa a lista na mesma linha, e as setas seguem trocando o evento', async () => {
  const many = Array.from({ length: 300 }, (_, n) => ({ id: `0000${String(n).padStart(8, '0')}-00`, channel: 'console', severity: 'info', ts: new Date(Date.UTC(2026, 9, 31, 21) + n * 1000).toISOString(), message: `linha ${n} ${'texto '.repeat((n % 5) * 20)}` }));
  const runner = await start({ sessions: [android], logs: many });
  const { page } = runner;
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const view = page.getByTestId('log-view');
    await view.locator('.log-line').first().waitFor();
    await view.hover();
    await page.mouse.wheel(0, -1500);
    await page.waitForTimeout(300);
    const top = () => view.evaluate(node => node.scrollTop);
    for (const close of [() => page.getByRole('button', { name: 'Voltar à lista' }).click(), () => page.keyboard.press('Escape')]) {
      const before = await top();
      expect(before).toBeGreaterThan(0);
      const box = await view.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const title = panel(page).getByRole('heading').first();
      await expect(title).toBeVisible();
      const opened = await title.textContent();
      await page.waitForTimeout(500);
      await page.keyboard.press('ArrowDown');
      await expect(title).not.toHaveText(opened);
      await page.keyboard.press('ArrowUp');
      await expect(title).toHaveText(opened);
      await close();
      await expect(panel(page)).toHaveCount(0);
      expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1);
    }
  } finally { await runner.close(); }
});

for (const width of [820, 960, 1100, 1280, 1440]) {
  for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
    test(`Logs: sem sobreposição nem rolagem horizontal indevida, tema ${theme}, ${width}px`, async () => {
      const runner = await start({ sessions: [android] });
      const { page } = runner;
      try {
        await page.setViewportSize({ width, height: 900 });
        await page.getByRole('button', { name: button }).click();
        const overlaps = () => page.evaluate(() => {
          const view = document.querySelector('[data-testid="log-view"]');
          const problems = [];
          if (view && view.scrollWidth > view.clientWidth + 4) problems.push(`rolagem horizontal na lista: ${view.scrollWidth} > ${view.clientWidth}, ${getComputedStyle(view).overflowX}, listaw=${document.querySelector('.log-list')?.clientWidth}`);
          const flyout = document.querySelector('.log-flyout');
          const body = flyout?.querySelector('.log-flyout-body');
          if (body && body.scrollWidth > body.clientWidth + 1) problems.push('rolagem horizontal no painel');
          for (const line of document.querySelectorAll('[data-testid="log-view"] .log-line')) {
            const cells = [...line.children].map(cell => cell.getBoundingClientRect()).filter(box => box.width > 0);
            for (let at = 1; at < cells.length; at++) if (cells[at].left < cells[at - 1].right - 1 && cells[at - 1].width > 0 && cells[at].left < cells[at - 1].left + cells[at - 1].width - 1) problems.push(`células sobrepostas: ${line.textContent.slice(0, 40)}`);
            const box = line.getBoundingClientRect();
            if (box.height > 40) problems.push(`linha quebrada: ${line.textContent.slice(0, 40)}`);
          }
          return problems;
        });
        expect(await overlaps()).toEqual([]);
        await row(page, '/api/itens').click();
        await expect(panel(page)).toBeVisible();
        expect(await overlaps()).toEqual([]);
        const size = await page.evaluate(() => [...document.querySelectorAll('.log-field .log-actions button svg, .log-flyout-head svg')].map(icon => Math.round(icon.getBoundingClientRect().width)));
        const shown = size.filter(value => value > 0); expect(Math.max(...shown) - Math.min(...shown), `tamanhos dos ícones: ${shown}`).toBeLessThanOrEqual(1);
      } finally { await runner.close(); }
    });
  }
}

const rich = { method: 'POST', url: 'https://api.exemplo.com/api/pedidos?pagina=2&filtro=ativos&nome=Jo%C3%A3o+Silva', status: 201, durationMs: 1340,
  requestHeaders: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Bearer ${'abcdef0123456789'.repeat(8)}`, 'X-Muito-Longo-Para-Caber-Numa-Linha-So-Sem-Quebrar-Nada': 'valor' },
  responseHeaders: { 'content-type': 'application/json', 'set-cookie': `sid=${'x'.repeat(120)}; Path=/; HttpOnly` },
  request: { kind: 'text', size: 24, contentType: 'application/x-www-form-urlencoded', text: 'produto=1&quantidade=2' },
  response: { kind: 'json', size: 160, contentType: 'application/json', text: JSON.stringify({ id: 7, itens: [{ nome: 'Café', preco: 12.5, ativo: true }, { nome: 'Pão', preco: 3, ativo: false }], observacao: null, endereco: 'Rua '.repeat(40) }) } };
const withStack = consoleLog('Falha ao carregar o pedido', 7, { severity: 'error', detail: { args: ['Falha', '{"a":{"b":[1,2,3]}}', { $o: 'Erro', p: [['codigo', 500]] }],
  stack: [{ function: 'carregar', url: 'http://127.0.0.1:4200/main.js', line: 12, column: 3 }, { function: '', url: 'http://127.0.0.1:4200/assets/vendor-com-nome-bem-comprido.js', line: 99, column: 1 }], url: 'http://127.0.0.1:4200/main.js', line: 12 } });

/** Nothing breaks the box: no horizontal scroll, every control and text inside the panel, buttons of the footer apart from each other, icon groups with one size. */
async function audit(page, label) {
  const problems = await page.evaluate(() => {
    const out = [];
    const flyout = document.querySelector('.log-flyout');
    if (!flyout) return ['painel fechado'];
    const box = flyout.getBoundingClientRect();
    if (document.documentElement.scrollWidth > innerWidth) out.push('a página rola na horizontal');
    for (const selector of ['.log-flyout', '.log-flyout-body', '[data-testid="log-view"]']) { const node = document.querySelector(selector); if (node && node.scrollWidth - node.clientWidth > 1) out.push(`${selector} rola na horizontal (${node.scrollWidth} > ${node.clientWidth}; mais largo: ${[...node.querySelectorAll('*')].filter(child => child.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).slice(0, 3).map(child => `${child.tagName}.${child.className}`)})`); }
    for (const element of flyout.querySelectorAll('button, dt, dd, summary, .request-meta, .segmented, .log-copy-menu')) {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.left < box.left - 1 || rect.right > box.right + 1) out.push(`${element.tagName}.${element.className} "${(element.textContent ?? '').slice(0, 24)}" passa do painel`);
    }
    const foot = [...flyout.querySelectorAll('.log-flyout-foot > button')].map(button => button.getBoundingClientRect());
    for (let a = 0; a < foot.length; a++) for (let b = a + 1; b < foot.length; b++) {
      const x = foot[a], y = foot[b];
      if (x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1) out.push('botões do rodapé se sobrepõem');
    }
    for (const group of flyout.querySelectorAll('.log-actions')) {
      const sizes = new Set([...group.querySelectorAll('button')].map(button => { const rect = button.getBoundingClientRect(); return `${Math.round(rect.width)}x${Math.round(rect.height)}`; }));
      if (sizes.size > 1) out.push(`grupo de ícones com tamanhos diferentes: ${[...sizes]}`);
    }
    const icons = new Set([...flyout.querySelectorAll('.log-actions svg, .log-flyout-foot svg')].map(svg => `${Math.round(svg.getBoundingClientRect().width)}`));
    if (icons.size > 1) out.push(`ícones de tamanhos diferentes: ${[...icons]}`);
    return out;
  });
  if (problems.length && process.env.MR_SHOTS_DIR) await page.screenshot({ path: path.join(process.env.MR_SHOTS_DIR, `falha-${label.replaceAll(' ', '-')}.png`) });
  expect(problems, label).toEqual([]);
}

test('Logs: o detalhe não quebra o layout em 2 temas e 5 larguras (sem rolagem horizontal, nada sobreposto, ícones do mesmo tamanho)', async () => {
  test.setTimeout(240000);
  const runner = await start({ sessions: [android], logs: [...logs, withStack], request: rich });
  const { page } = runner;
  const shots = process.env.MR_SHOTS_DIR;
  try {
    for (const theme of ['dark', 'light']) for (const width of [820, 960, 1100, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const [name, target] of [['rede', '/api/itens'], ['console', 'Falha ao carregar o pedido']]) {
        const line = row(page, target);
        if (await panel(page).count()) await page.getByRole('button', { name: 'Fechar detalhe' }).click();
        await line.click();
        await expect(panel(page)).toBeVisible();
        if (name === 'rede') { await expect(page.getByTestId('request-detail')).toContainText('itens'); await panel(page).getByText('Cabeçalhos da requisição').click(); await panel(page).locator('[aria-haspopup="menu"]').click(); }
        await audit(page, `${name} ${theme} ${width}`);
        if (shots) await page.screenshot({ path: path.join(shots, `logs-${name}-${theme}-${width}.png`) });
      }
    }
  } finally { await runner.close(); }
});

test('Logs: cada tipo de conteúdo abre formatado, o original é um clique e a cópia segue a visão ligada', async () => {
  test.setTimeout(120000);
  const runner = await start({ sessions: [android], request: rich });
  const { page } = runner;
  try {
    await row(page, '/api/itens').click();
    const lines = () => page.getByTestId('request-body').last().locator('.request-line');
    const content = () => page.getByRole('group', { name: 'Ações do conteúdo' }).last();
    const view = name => page.getByRole('group', { name: 'Formato do conteúdo' }).last().getByRole('button', { name });
    const copied = () => runner.app.evaluate(({ clipboard }) => clipboard.readText());
    const body = (kind, contentType, text) => ({ kind, size: text.length, contentType, text });
    const open = async (response, extra = {}) => {
      runner.change({ request: { ...rich, ...extra, response } });
      await row(page, 'Última linha.').click(); await row(page, '/api/itens').click();
      await expect(page.getByTestId('request-detail')).toBeVisible();
    };
    // XML: indented, with the original one click away; Copiar takes what is on.
    await open(body('text', 'application/xml', '<a><b>1</b><c x="2"/></a>'));
    await expect(lines()).toHaveCount(4);
    await content().getByRole('button', { name: 'Copiar conteúdo' }).click();
    await expect.poll(copied).toBe('<a>\n  <b>1</b>\n  <c x="2"/>\n</a>');
    await view('Original').click();
    await expect(lines()).toHaveCount(1);
    await content().getByRole('button', { name: 'Copiar conteúdo' }).click();
    await expect.poll(copied).toBe('<a><b>1</b><c x="2"/></a>');
    // Minified JavaScript.
    await open(body('text', 'application/javascript', 'function a(){var b=1;return b}'.repeat(8)));
    await expect.poll(() => lines().count()).toBeGreaterThan(20);
    // A form body becomes a table of decoded fields, like the query string of the URL.
    await open(body('text', 'application/x-www-form-urlencoded', 'nome=Jo%C3%A3o+Silva&ativo=1'));
    await expect(page.getByTestId('pairs-table').last().locator('.log-field')).toHaveCount(2);
    await expect(page.getByTestId('pairs-table').last()).toContainText('João Silva');
    await panel(page).getByText(/Parâmetros da URL/).click();
    await expect(page.getByTestId('pairs-table').first()).toContainText('João Silva');
    // Base64 shows what it is and its size, and the original on request.
    await open(body('text', 'text/plain', 'SGVsbG8sIG11bmRvLCB0ZXh0byBlbSBiYXNlNjQgcGFyYSBjb25mZXJpcg=='));
    await expect(panel(page)).toContainText('Base64 · ');
    await view('Original').click();
    await expect(lines()).toHaveCount(1);
    // Text that is nothing in particular has no toggle.
    await open(body('text', 'text/plain', 'só uma frase'));
    await expect(page.getByRole('group', { name: 'Formato do conteúdo' }).last()).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Logs: "Mostrar só isso" e "Esconder isso" viram chips que se removem; o painel de erro mostra o valor em árvore e a pilha com arquivo:linha', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [android], logs: [...logs, withStack] });
  const { page } = runner;
  try {
    const list = page.getByTestId('log-view').locator('.log-line');
    await expect(list.first()).toBeVisible();
    const total = await list.count();
    await row(page, 'Falha ao carregar o pedido').click();
    await panel(page).locator('.log-field', { hasText: 'Nível' }).getByRole('button', { name: /Mostrar só Nível/ }).click({ force: true });
    const chips = page.getByRole('list', { name: 'Filtros do detalhe' });
    await expect(chips).toContainText('Só Nível: Erro');
    await expect(list.filter({ hasText: 'Última linha.' })).toHaveCount(0);
    await chips.getByRole('button', { name: /Remover filtro/ }).click();
    await expect(chips).toHaveCount(0);
    await expect(list).toHaveCount(total);
    await row(page, 'Última linha.').click();
    await panel(page).locator('.log-field', { hasText: 'Origem' }).getByRole('button', { name: /Esconder Origem/ }).click({ force: true });
    await expect(chips).toContainText('Sem Origem: App');
    await expect(row(page, 'Última linha.')).toHaveCount(0);
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(chips).toHaveCount(0);
    await row(page, 'Falha ao carregar o pedido').click();
    const tree = panel(page).getByTestId('value-tree');
    await expect(tree).toContainText('JSON');
    await expect(tree).toContainText('Erro');
    const frames = panel(page).locator('.stack-trace li');
    await panel(page).locator('.stack-trace summary').click();
    await expect(frames).toHaveCount(2);
    await expect(frames.first().locator('.frame-at')).toHaveText('main.js:12');
    await expect(frames.last().locator('.frame-at')).toHaveText('vendor-com-nome-bem-comprido.js:99');
    await page.getByRole('button', { name: 'Copiar com a pilha' }).click();
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toContain('em carregar (http://127.0.0.1:4200/main.js:12:3)');
  } finally { await runner.close(); }
});

test('Logs: o menu "Copiar" se opera pelo teclado e diz "Copiado"', async () => {
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    await row(page, '/api/itens').click();
    const trigger = panel(page).locator('[aria-haspopup="menu"]');
    await expect(trigger).toHaveText('Copiar');
    await trigger.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Copiar' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Copiar cURL', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Copiar como fetch' })).toBeFocused();
    await expect(page.getByRole('menuitem', { name: /Windows/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Enter'); await page.keyboard.press('End'); await page.keyboard.press('Enter');
    await expect(panel(page).locator('.log-flyout-foot [role="status"]')).toHaveText('Copiado');
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toContain('GET https://api.exemplo.com/api/itens?pagina=2');
  } finally { await runner.close(); }
});

test('Logs: objeto que chega como texto no console ("request … {…}") abre como árvore e pode ser copiado formatado', async () => {
  const line = consoleLog('request https://api.exemplo.com/v1/auth {"method":"post","data":{"grant_type":"client_credentials"}} null', 7);
  const runner = await start({ sessions: [android], logs: [...logs, line] });
  const { page } = runner;
  try {
    await row(page, 'request https://api.exemplo.com/v1/auth').click();
    const tree = panel(page).getByTestId('value-tree');
    await expect(tree).toContainText('request https://api.exemplo.com/v1/auth');
    await expect(tree.locator('.tree-key', { hasText: 'method' })).toBeVisible();
    await expect(tree.locator('.tree-key', { hasText: 'grant_type' })).toBeVisible();
    await panel(page).getByRole('button', { name: 'Copiar objeto' }).click();
    await expect.poll(() => runner.app.evaluate(({ clipboard }) => clipboard.readText())).toContain('"grant_type": "client_credentials"');
  } finally { await runner.close(); }
});
