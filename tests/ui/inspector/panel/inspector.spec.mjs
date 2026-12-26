import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import { mkdtemp, realpath, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from '../../support/page/renderer.mjs';

const repo = path.resolve('.');
const WEB = '44444444-4444-4444-8444-444444444444';
const shots = path.join(repo, '.godmode/runs/m4/inspetor');
const url = file => pathToFileURL(path.join(repo, file)).href;

// The core is the real inspector (hub, DevTools frontend, store hook, SQL panel source) on a real Chromium page of this Electron: only the session around it is faked.
const fakeCore = ({ debugPort }) => [
  'import { readFileSync } from "node:fs";',
  `import { createInspector } from "${url('src/contexts/observation/application/inspector/hub/inspector.mjs')}";`,
  `import { createInspectorHub } from "${url('src/contexts/observation/infrastructure/inspector/connection/hub.mjs')}";`,
  `import { linkFromSocket } from "${url('src/contexts/observation/infrastructure/inspector/connection/agent-link.mjs')}";`,
  `import WebSocket from "${url('node_modules/ws/wrapper.mjs')}";`,
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let held;',
  'const linkOf = async () => { if (held) return held;',
  `  const list = await (await fetch("http://127.0.0.1:${debugPort}/json/list")).json();`,
  '  const target = list.find(item => item.title === "mr-proof"); if (!target) throw Object.assign(new Error(), { code: "INSPECTOR_UNAVAILABLE" });',
  '  const socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });',
  '  held = { via: "cdp", link: linkFromSocket(socket) }; return held; };',
  `const inspector = createInspector({ hub: createInspectorHub({ assetsDir: ${JSON.stringify(path.join(repo, 'dist/inspector/ui'))} }), linkOf, databasesOf: async () => undefined, openCopy: async () => { throw new Error("none"); } });`,
  'process.parentPort.on("message", async ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  try {',
  '    if (channel === "catalog.list") result = []; else if (channel === "settings.get") result = {}; else if (channel === "session.list") result = data.sessions; else if (channel === "logs.query") result = [];',
  '    else if (channel === "inspector.open") result = await inspector.open(payload.sessionId); else if (channel === "inspector.close") { await inspector.close(payload.sessionId); held = undefined; result = { closed: true }; }',
  '    else if (channel === "session.stop") { for (const session of data.sessions) session.state = "STOPPED"; result = {}; }',
  '    else if (channel === "inspector.storage") result = await inspector.storage(payload); else if (channel === "inspector.performance") result = await inspector.performance(payload); else if (channel === "inspector.store") result = await inspector.store(payload);',
  '  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.code ?? "RUNNER_IO_FAILURE", reason: error.details?.reason } }); return; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

const page = `<!doctype html><meta charset="utf-8"><title>mr-proof</title><style>#alvo{color:rgb(255,0,0);font:24px system-ui}</style>
<h1 id="alvo">Página de teste</h1>
<script>
console.log('oi');
localStorage.setItem('chave', 'valor');
const open = indexedDB.open('loja', 1);
open.onupgradeneeded = () => { const store = open.result.createObjectStore('itens', { keyPath: 'id' }); store.put({ id: 1, nome: 'Camiseta', preco: 59.9 }); store.put({ id: 2, nome: 'Boné', preco: 39 }); };
const ext = window.__REDUX_DEVTOOLS_EXTENSION__;
const link = ext && ext.connect({ name: 'loja' });
let state = { carrinho: [], total: 0 };
if (link) link.init(state);
window.dispatch = type => { state = { carrinho: [...state.carrinho, type], total: state.total + 1 }; if (link) link.send({ type }, state); };
</script>`;

test('A aba Inspetor abre Elementos (DevTools), Armazenamento (local, sessão, cookies e IndexedDB numa árvore só) e Store de uma página real, nos dois temas, sem Console nem Rede', async () => {
  test.setTimeout(120000);
  await mkdir(shots, { recursive: true });
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-inspector-')));
  const debugPort = 9333 + Math.floor(Math.random() * 500);
  const site = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(page); });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore({ debugPort }));
  const fixture = path.join(dataDir, 'fixture.json');
  await writeFile(fixture, JSON.stringify({ sessions: [{ id: WEB, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.', `--remote-debugging-port=${debugPort}`], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  try {
    const runner = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }, address) => { const window = new BrowserWindow({ width: 800, height: 600, show: false }); return window.loadURL(address); }, `http://127.0.0.1:${site.address().port}/`);
    await runner.setViewportSize({ width: 1280, height: 900 });
    await runner.getByRole('button', { name: 'Sessões', exact: true }).click();

    // Desempenho is a tab of the session; the other panels are the inspector's own.
    const open = async tab => { if (tab === 'Desempenho') await runner.getByRole('tab', { name: 'Desempenho' }).click(); else { await runner.getByRole('tab', { name: 'Inspetor' }).click(); await runner.getByRole('tab', { name: tab, exact: true }).click(); } };
    const missing = [];
    runner.on('response', response => { if (response.status() >= 400) missing.push(`${response.status()} ${response.url()}`); });
    const started = Date.now();
    await runner.getByRole('tab', { name: 'Inspetor' }).click();
    const frame = runner.frameLocator('iframe[title^="Inspetor"]');
    await expect(frame.locator('.tabbed-pane').first()).toBeVisible({ timeout: 30000 });
    const openMs = Date.now() - started;
    console.log(`inspetor pronto em ${openMs} ms`);
    await runner.waitForTimeout(1500);
    for (const [theme, button] of [['claro', 'Tema claro'], ['escuro', 'Tema escuro']]) {
      await runner.getByRole('button', { name: button }).click();
      await runner.waitForTimeout(400);
      await runner.screenshot({ path: path.join(shots, `inspetor-elementos-${theme}.png`) });
    }
    await expect(runner.getByRole('tablist', { name: 'Painéis do inspetor' }).getByRole('tab')).toHaveText(['Elementos', 'Armazenamento', 'Store']);
    await expect(runner.getByRole('tablist', { name: 'O que observar na sessão' }).getByRole('tab')).toHaveText(['Logs', 'Inspetor', 'Aparelho e rede', 'Desempenho']);
    await runner.getByRole('tab', { name: 'Elementos' }).click();
    await runner.waitForTimeout(900);
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find(item => item.getTitle() !== 'mr-proof').webContents.send('runner:event', { event: 'inspector.state', payload: { sessionId: id, state: 'restarting' } }), WEB);
    await expect(runner.getByText('O app reiniciou: reconectando.')).toBeVisible();
    await expect(runner.locator('iframe[title^="Inspetor"]')).toHaveCount(0);
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find(item => item.getTitle() !== 'mr-proof').webContents.send('runner:event', { event: 'inspector.state', payload: { sessionId: id, state: 'ready' } }), WEB);
    await expect(runner.frameLocator('iframe[title^="Inspetor"]').locator('.tabbed-pane').first()).toBeVisible({ timeout: 30000 });
    await expect(runner.getByText('O app reiniciou: reconectando.')).toHaveCount(0);
    expect(missing, 'o frontend do DevTools empacotado não pode pedir arquivo que o pacote não tem').toEqual([]);
    await runner.getByRole('tab', { name: 'Armazenamento' }).click();
    await expect(runner.getByRole('cell', { name: 'chave', exact: true })).toBeVisible();
    await expect(runner.getByRole('cell', { name: 'valor', exact: true })).toBeVisible();
    await runner.getByRole('button', { name: 'loja' }).click();
    await runner.getByRole('button', { name: /itens/ }).click();
    await expect(runner.getByRole('listitem').filter({ hasText: 'nome: "Camiseta"' })).toBeVisible();
    await runner.screenshot({ path: path.join(shots, 'inspetor-armazenamento-escuro.png') });

    await open('Desempenho');
    await expect(runner.getByTestId('performance-panel').getByText('Nós do DOM')).toBeVisible();
    await expect(runner.getByTestId('performance-panel').getByText('Memória em uso')).toBeVisible();
    await runner.getByRole('button', { name: 'Coletar lixo' }).click();
    await expect(runner.getByText('Lixo coletado antes desta medida.')).toBeVisible();
    await runner.screenshot({ path: path.join(shots, 'inspetor-desempenho-escuro.png') });
    await open('Store');
    await expect(runner.getByText('Nenhum store conectado')).toBeVisible();
    await expect(runner.getByTestId('inspector-notice-store')).toContainText('O Runner não encontrou um store neste app');
    for (const [theme, button, width] of [['claro', 'Tema claro', 1280], ['claro', 'Tema claro', 420], ['escuro', 'Tema escuro', 1280], ['escuro', 'Tema escuro', 420]]) {
      await runner.getByRole('button', { name: button }).click();
      await runner.setViewportSize({ width, height: 900 });
      const box = await runner.getByRole('status').filter({ hasText: 'Nenhum store conectado' }).evaluate(node => {
        const icon = node.querySelector('svg').getBoundingClientRect(), body = node.querySelector('.session-notice-body').getBoundingClientRect(), outer = node.getBoundingClientRect();
        return { sideBySide: body.left >= icon.right && Math.abs(body.top - icon.top) < 12, inside: outer.left >= 0 && outer.right <= window.innerWidth, iconSize: icon.width, bordered: getComputedStyle(node).borderTopWidth };
      });
      expect(box).toEqual({ sideBySide: true, inside: true, iconSize: 16, bordered: '1px' });
      const underlined = await runner.getByRole('tab').evaluateAll(tabs => tabs.filter(tab => getComputedStyle(tab).borderBottomColor !== 'rgba(0, 0, 0, 0)').map(tab => tab.textContent.trim()));
      expect(underlined).toEqual(['Inspetor', 'Store']);
      if (width === 1280) {
        const note = await runner.locator('.local-note').evaluate(node => ({ text: node.getBoundingClientRect().left, button: node.querySelector('button').getBoundingClientRect().left }));
        expect(Math.abs(note.button - note.text)).toBeLessThan(1);
      }
      await runner.screenshot({ path: path.join(shots, `store-sem-store-${theme}-${width}.png`) });
    }
    await runner.setViewportSize({ width: 1280, height: 900 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(item => item.getTitle() === 'mr-proof').webContents.reload());
    await runner.waitForTimeout(1200);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(item => item.getTitle() === 'mr-proof').webContents.executeJavaScript('dispatch("carrinho/adicionar"); dispatch("carrinho/adicionar")'));
    await expect(runner.getByRole('button', { name: /carrinho\/adicionar/ }).first()).toBeVisible({ timeout: 8000 });
    await runner.getByRole('button', { name: /carrinho\/adicionar/ }).last().click();
    await expect(runner.getByRole('heading', { name: 'O que mudou' })).toBeVisible();
    await runner.screenshot({ path: path.join(shots, 'inspetor-store-escuro.png') });

    const layout = path.join(repo, '.godmode/runs/m4/layout');
    await mkdir(layout, { recursive: true });
    for (const [width, height] of [[1280, 900], [420, 900]]) {
      await runner.setViewportSize({ width, height });
      for (const [theme, button] of [['claro', 'Tema claro'], ['escuro', 'Tema escuro']]) {
        await runner.getByRole('button', { name: button }).click();
        for (const tab of ['Elementos', 'Armazenamento', 'Desempenho', 'Store']) {
          await open(tab);
          await runner.waitForTimeout(['Elementos', 'Desempenho'].includes(tab) ? 1100 : 500);
          await runner.screenshot({ path: path.join(layout, `${tab.toLowerCase()}-${theme}-${width}.png`), fullPage: width < 800 });
          await runner.screenshot({ path: path.join(shots, `inspetor-${tab.toLowerCase()}-${theme}-${width}.png`), fullPage: width < 800 });
        }
      }
    }
    await runner.setViewportSize({ width: 420, height: 900 });
    await runner.waitForTimeout(400);
    await runner.screenshot({ path: path.join(shots, 'inspetor-store-420.png'), fullPage: true });
    await open('Elementos');
    await runner.screenshot({ path: path.join(shots, 'inspetor-elementos-420.png'), fullPage: true });
    await runner.evaluate(() => window.runner.invoke('session.stop', { sessionId: '44444444-4444-4444-8444-444444444444' }));
    await app.evaluate(({ BrowserWindow }, id) => BrowserWindow.getAllWindows().find(item => item.getTitle() !== 'mr-proof').webContents.send('runner:event', { event: 'session.changed', payload: { id, state: 'STOPPED' } }), WEB);
    await expect(runner.getByTestId('inspector')).toHaveCount(0, { timeout: 15000 });
  } finally { await app.close(); await server.close(); site.close(); await rm(dataDir, { recursive: true, force: true }); }
});
