import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from '../../support/page/renderer.mjs';

const repo = path.resolve('.');
const WEB = '55555555-5555-4555-8555-555555555555';
const url = file => pathToFileURL(path.join(repo, file)).href;

// The core is the real inspector, hub and agent script; the page is a real one in this Electron, reached by its DevTools socket ("cdp") or through the injected agent ("agent"), as on an iPhone.
const fakeCore = ({ debugPort, mode }) => [
  'import http from "node:http"; import { readFileSync, writeFileSync } from "node:fs";',
  `import { createInspector } from "${url('src/contexts/observation/application/inspector/hub/inspector.mjs')}";`,
  `import { createInspectorHub } from "${url('src/contexts/observation/infrastructure/inspector/connection/hub.mjs')}";`,
  `import { linkFromSocket } from "${url('src/contexts/observation/infrastructure/inspector/connection/agent-link.mjs')}";`,
  `import { agentPage } from "${url('src/contexts/observation/infrastructure/inspector/connection/agent-page.mjs')}";`,
  `import WebSocket, { WebSocketServer } from "${url('node_modules/ws/wrapper.mjs')}";`,
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  `const mode = ${JSON.stringify(mode)};`,
  `const agentSource = readFileSync(${JSON.stringify(path.join(repo, 'dist/inspector/agent/chobitsu.js'))}, "utf8");`,
  'const html = `<!doctype html><meta charset="utf-8"><title>mr-proof</title><link rel="stylesheet" href="/site.css"><h1 id="alvo" style="margin:3px">Alvo</h1>${mode === "agent" ? "<script src=\\"/agent.js\\"></script>" : ""}`;',
  'const site = http.createServer((request, response) => {',
  '  const path = request.url.split("?")[0];',
  '  if (path === "/agent.js") { response.setHeader("content-type", "text/javascript"); response.end(agentPage(agentSource)); }',
  '  else if (path === "/site.css") { response.setHeader("content-type", "text/css"); response.end("#alvo{color:rgb(255,0,0);font-size:20px;padding:4px;padding-left:2px}\\nh1{word-spacing:7px}\\n@media (min-width:1px){#alvo{letter-spacing:2px}}\\n"); }',
  '  else { response.setHeader("content-type", "text/html; charset=utf-8"); response.end(html); } });',
  'let agent; const wss = new WebSocketServer({ noServer: true });',
  'site.on("upgrade", (request, socket, head) => wss.handleUpgrade(request, socket, head, ws => { agent = linkFromSocket(ws); }));',
  'await new Promise(resolve => site.listen(0, "127.0.0.1", resolve));',
  'writeFileSync(`${process.env.MR_DATA_DIR}/site-port`, String(site.address().port));',
  'let held;',
  'const linkOf = async () => {',
  '  if (mode === "agent") { for (let waited = 0; !agent && waited < 100; waited++) await new Promise(resolve => setTimeout(resolve, 100)); return { via: "agent", link: agent }; }',
  '  if (held) return held;',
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
  '  } catch (error) { process.parentPort.postMessage({ id, ok: false, error: { code: error.code ?? "RUNNER_IO_FAILURE", reason: error.details?.reason } }); return; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

for (const mode of ['cdp', 'agent']) {
  test(`Estilos: editar element.style e uma regra de folha de estilo muda a página (${mode === 'agent' ? 'agente do Live Reload, como no iPhone' : 'protocolo do navegador'})`, async () => {
    test.setTimeout(120000);
    const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-css-edit-')));
    const debugPort = 9333 + Math.floor(Math.random() * 500);
    await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore({ debugPort, mode }));
    const fixture = path.join(dataDir, 'fixture.json');
    await writeFile(fixture, JSON.stringify({ sessions: [{ id: WEB, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }] }));
    const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
    await server.listen();
    const app = await electron.launch({ args: ['.', `--remote-debugging-port=${debugPort}`], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    try {
      const runner = await app.firstWindow();
      const port = await expect.poll(() => readFile(path.join(dataDir, 'site-port'), 'utf8').catch(() => ''), { timeout: 15000 }).toMatch(/^\d+$/).then(() => readFile(path.join(dataDir, 'site-port'), 'utf8'));
      await app.evaluate(({ BrowserWindow }, address) => { const window = new BrowserWindow({ width: 800, height: 600, show: false }); return window.loadURL(address); }, `http://127.0.0.1:${port}/`);
      const computed = property => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows().find(item => item.getTitle() === 'mr-proof').webContents.executeJavaScript(`getComputedStyle(document.getElementById('alvo')).${name}`), property);
      expect(await computed('fontSize')).toBe('20px');
      await runner.setViewportSize({ width: 1280, height: 900 });
      await runner.getByRole('button', { name: 'Sessões', exact: true }).click();
      await runner.getByRole('tab', { name: 'Inspetor' }).click();
      const frame = runner.frameLocator('iframe[title^="Inspetor"]');
      await expect(frame.locator('.tabbed-pane').first()).toBeVisible({ timeout: 30000 });
      await frame.getByText('id="alvo"').first().click();
      const edit = async (property, text) => {
        const value = frame.locator('.styles-section li:not(.implicit):not(.overloaded)', { has: frame.locator(`.webkit-css-property:text-is("${property}")`) }).first().locator('.value').first();
        await value.click();
        await runner.keyboard.press('Meta+A');
        await runner.keyboard.type(text, { delay: 80 });
        await runner.keyboard.press('Enter');
      };
      // The pane redraws while the page's styles arrive, which drops an edit typed too early: an edit is tried again until the page shows it.
      await expect(async () => { await edit('margin', '9px'); await expect.poll(() => computed('marginTop'), { timeout: 3000 }).toBe('9px'); }, 'element.style editado pelo painel').toPass({ timeout: 30000 });
      await expect(async () => { await edit('font-size', '33px'); await expect.poll(() => computed('fontSize'), { timeout: 3000 }).toBe('33px'); }, 'regra da folha de estilo editada pelo painel').toPass({ timeout: 30000 });
      await expect(async () => { await edit('letter-spacing', '9px'); await expect.poll(() => computed('letterSpacing'), { timeout: 3000 }).toBe('9px'); }, 'regra dentro de @media editada pelo painel').toPass({ timeout: 30000 });
      await expect(frame.locator('.styles-section .media-list, .styles-section .query-text').first()).toContainText('min-width');
      await expect(frame.locator('.styles-section', { has: frame.locator('.webkit-css-property:text-is("letter-spacing")') }).first()).toContainText('site.css:3');
      await expect(async () => { await edit('padding-left', '13px'); await expect.poll(() => computed('paddingLeft'), { timeout: 3000 }).toBe('13px'); }, 'longhand editado ao lado do shorthand').toPass({ timeout: 30000 });
      await expect(async () => {
        const row = frame.locator('.styles-section li', { has: frame.locator('.webkit-css-property:text-is("padding")') }).first();
        if ((await row.getAttribute('aria-expanded')) !== 'true') await row.locator('.expand-icon').click();
        await expect(frame.locator('.styles-section li.implicit', { hasText: 'padding-top' }).first()).toBeVisible({ timeout: 3000 });
      }, 'longhands do shorthand listados ao expandir').toPass({ timeout: 30000 });
      expect(await computed('wordSpacing')).toBe('7px');
      await expect(async () => {
        const selector = frame.locator('.styles-section', { has: frame.locator('.webkit-css-property:text-is("word-spacing")') }).locator('.selector').first();
        await selector.click();
        await runner.keyboard.press('Meta+A');
        await runner.keyboard.type('h2', { delay: 80 });
        await runner.keyboard.press('Enter');
        await expect.poll(() => computed('wordSpacing'), { timeout: 3000 }).not.toBe('7px');
      }, 'seletor editado pelo painel').toPass({ timeout: 30000 });
      await frame.getByRole('button', { name: 'New Style Rule' }).click();
      await runner.keyboard.press('Enter');
      const created = frame.locator('.styles-section:not(.blank-section)', { hasText: 'inspector-stylesheet' }).first();
      await expect(created).toBeVisible({ timeout: 10000 });
      await expect(async () => {
        await created.locator('.style-properties').click({ position: { x: 4, y: 2 }, force: true });
        await runner.keyboard.type('text-indent', { delay: 80 });
        await runner.keyboard.press('Enter');
        await runner.keyboard.type('6px', { delay: 80 });
        await runner.keyboard.press('Enter');
        await expect.poll(() => computed('textIndent'), { timeout: 3000 }).toBe('6px');
      }, 'propriedade escrita na regra nova do "+" do painel').toPass({ timeout: 30000 });
    } finally { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); }
  });
}
