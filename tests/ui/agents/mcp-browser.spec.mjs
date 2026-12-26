import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import { handleMessage } from '../../../src/mcp.mjs';
import { createInspector } from '../../../src/contexts/observation/application/inspector/hub/inspector.mjs';
import { createWebOps } from '../../../src/contexts/devices/infrastructure/web/operations/ops-web.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

// The agent's tools in a real Chromium page: the words go through the MCP server into the same application code the window uses (the inspector and the web device ops).
test('o Claude muda o ambiente do navegador e lê o armazenamento e o desempenho com as palavras da pessoa, em português e em inglês', async () => {
  const site = http.createServer((request, response) => {
    if (request.url === '/app.js') { response.setHeader('content-type', 'text/javascript'); response.end('window.alvo = function () {\n  window.__antes = 1;\n  window.__depois = 2;\n  return 42;\n};\n'); return; }
    response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>mr</title><h1>oi</h1><script src="/app.js"></script>');
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  try {
    const page = await app.firstWindow();
    const context = page.context();
    await page.goto(`http://127.0.0.1:${site.address().port}/`);
    await page.evaluate(() => { localStorage.setItem('chave', 'valor'); });
    const cdp = await context.newCDPSession(page);
    const link = { command: (method, params = {}) => cdp.send(method, params),
      subscribe: handler => { const events = ['Debugger.scriptParsed', 'Debugger.paused']; const listeners = events.map(name => { const listener = params => handler(name, params); cdp.on(name, listener); return [name, listener]; }); return () => { for (const [name, listener] of listeners) cdp.off(name, listener); }; } };
    const inspector = createInspector({ hub: {}, linkOf: async () => ({ link, via: 'cdp' }), databasesOf: async () => undefined, openCopy: async () => { throw new Error('sem sqlite'); } });
    const ops = createWebOps({ command: link.command });
    const logsAsked = [];
    const core = async (channel, payload) => {
      if (channel === 'device.operate') { const entry = ops[`${payload.kind}.${payload.op}`]; if (!entry?.run) throw Object.assign(new Error(), { code: 'DEVICE_OPERATION_UNSUPPORTED', reason: entry?.unsupported }); await entry.run(payload.params); return { ok: true, resumo: `${payload.kind}.${payload.op}` }; }
      if (channel === 'inspector.storage') return inspector.storage(payload);
      if (channel === 'inspector.performance') return inspector.performance(payload);
      if (channel === 'inspector.sources') return inspector.sources(payload);
      if (channel === 'logs.query') { logsAsked.push(payload); return []; }
      throw new Error(`canal ${channel}`);
    };
    const say = async (tool, args) => {
      const reply = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: { session: SESSION, ...args } } }, core, '');
      return reply.result.content[0].text;
    };

    expect(await say('device_environment', { say: 'deixa sem internet' })).toContain('network.offline');
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    await say('device_environment', { say: 'volta a rede' });
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    await say('device_environment', { say: 'estou em São Paulo' });
    const position = await page.evaluate(() => new Promise(resolve => navigator.geolocation.getCurrentPosition(found => resolve(found.coords.latitude))));
    expect(Math.round(position)).toBe(-24);
    expect(await say('device_environment', { say: 'faz alguma coisa aí' })).toMatch(/Não entendi[\s\S]*deixa sem internet/);

    expect(await say('inspector_storage', { say: 'mostra o localStorage' })).toContain('chave');
    expect(await say('inspector_storage', { say: 'o que tem no banco' })).toContain('"indexeddb"');
    expect(await say('inspector_storage', { say: 'show me the cookies' })).toContain('cookies');
    expect(await say('inspector_storage', { say: 'mostra o armazenamento' })).toMatch(/Não entendi[\s\S]*localStorage/);
    expect(await say('inspector_performance', { gc: true })).toMatch(/heapUsedBytes/);

    // Fontes: the same debugger channel as the tab, by the person's words.
    expect(await say('inspector_sources', { say: 'lista os scripts' })).toContain('app.js');
    expect(await say('inspector_sources', { say: 'mostra o código do app.js' })).toContain('window.__antes = 1');
    expect(await say('inspector_sources', { say: 'roda isso no app: 20 + 22' })).toContain('42');
    expect(await say('inspector_sources', { say: 'põe um breakpoint na linha 3 do app.js' })).toContain('breakpointId');
    expect(await say('inspector_sources', { say: 'põe um breakpoint na linha 4 do app.js' })).toContain('breakpointId');
    const call = page.evaluate(() => window.alvo());
    const settled = await Promise.race([call.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 800))]);
    expect(settled, 'a página devia estar parada no primeiro breakpoint').toBe(false);
    // Listing the scripts while paused neither resumes the page nor drops a breakpoint: the second one is still there.
    expect(await say('inspector_sources', { say: 'lista os scripts' })).toMatch(/"paused":true/);
    expect(await say('inspector_sources', { say: 'continua' })).toMatch(/"paused":true/);
    expect(await say('inspector_sources', { say: 'continua' })).toMatch(/"paused":false/);
    expect(await call).toBe(42);
    expect(await say('inspector_sources', { say: 'tira o breakpoint da linha 3 do app.js' })).toContain('removed');
    expect(await say('inspector_sources', { say: 'faz o que der' })).toMatch(/Não entendi[\s\S]*continua/);
    await say('session_logs', { say: 'o que deu erro' });
    await say('session_logs', { say: 'as chamadas que falharam' });
    expect(logsAsked[0]).toMatchObject({ minSeverity: 'error' });
    expect(logsAsked[1]).toMatchObject({ channels: ['http'], statusMin: 400 });
    expect(await say('session_logs', { say: 'blablabla' })).toMatch(/Não entendi[\s\S]*o que deu erro/);
  } finally { await app.close(); site.close(); }
});
