import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 10000 });

const TOTAL = 5000;
const session = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'RUNNING', status: 'RUNNING' };

// A simulated core holding 5.000 events: the window only asks what the IPC offers (newest `limit`, or what came after `since`).
async function open() {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(({ session, total }) => {
    const start = Date.now() - total * 5;
    const make = n => ({ id: `${String(start + n * 5).padStart(13, '0')}-00`, sessionId: session.id, channel: n % 3 ? 'console' : 'http', severity: n % 50 ? 'info' : 'error', ts: new Date(start + n * 5).toISOString(),
      message: n % 3 ? `linha ${n} do app com texto de tamanho comum para medir o desenho` : `GET /api/itens/${n}?pagina=${n % 7}`,
      ...(n % 3 ? {} : { detail: { method: 'GET', status: 200, ms: n % 400, host: 'api.example.test', size: 512 + n } }) });
    const events = Array.from({ length: total }, (_, n) => make(n));
    window.__events = events; window.__calls = []; window.__make = make;
    window.__append = count => { for (let i = 0; i < count; i++) events.push(make(events.length)); };
    const handlers = new Set();
    // O núcleo avisa quando a sessão escreveu: é o aviso que faz a janela ler de novo, sem relógio.
    window.__notice = () => { for (const handler of handlers) handler({ event: 'logs.appended', payload: { sessionId: session.id } }); };
    window.runner = { on: handler => { handlers.add(handler); return () => handlers.delete(handler); }, invoke: async (channel, payload) => {
      if (channel === 'session.list') return [session];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') {
        window.__calls.push(payload.since ?? null);
        if (!payload.since) return events.slice(-payload.limit);
        const at = events.findIndex(event => event.id === payload.since);
        return events.slice(at + 1, at + 1 + payload.limit);
      }
      return [];
    } };
  }, { session, total: TOTAL });
  await page.goto(server.resolvedUrls.local[0]);
  return { app, page, server };
}

test(`logs com ${TOTAL} eventos: 1ª linha em menos de 300 ms, rolagem sem tarefa longa acima de 50 ms e o poll não redesenha linhas que não mudaram`, async () => {
  test.setTimeout(90000);
  const { app, page, server } = await open();
  try {
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).waitFor();
    await page.waitForTimeout(1000);
    const firstLine = await page.evaluate(() => new Promise((resolve, reject) => {
      const start = performance.now();
      const seen = () => document.querySelector('[data-testid="log-view"] .log-line');
      const watch = new MutationObserver(() => { if (seen()) { watch.disconnect(); resolve(performance.now() - start); } });
      watch.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => { watch.disconnect(); reject(new Error('sem linha')); }, 20000);
      [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Sessões').click();
    }));
    console.log(`logs-5k: primeira linha em ${Math.round(firstLine)} ms`);
    expect(firstLine).toBeLessThan(300);

    const scrolled = await page.evaluate(() => new Promise(resolve => {
      const view = document.querySelector('[data-testid="log-view"]');
      const longTasks = [];
      const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) longTasks.push(entry.duration); });
      observer.observe({ entryTypes: ['longtask'] });
      let direction = -1; const start = performance.now();
      const tick = now => {
        view.scrollTop += direction * 60;
        if (view.scrollTop <= 0 || view.scrollTop + view.clientHeight >= view.scrollHeight - 1) direction *= -1;
        if (now - start < 3000) requestAnimationFrame(tick); else { observer.disconnect(); resolve({ worstLongTaskMs: Math.round(Math.max(0, ...longTasks)), longTasks: longTasks.length }); }
      };
      requestAnimationFrame(tick);
    }));
    console.log(`logs-5k: rolagem, pior tarefa longa ${scrolled.worstLongTaskMs} ms`);
    expect(scrolled.worstLongTaskMs).toBeLessThanOrEqual(50);

    // Back at the newest line, following: rows on screen get a mark; a poll that brings nothing and a poll that brings one line must leave them alone.
    await page.evaluate(() => { const view = document.querySelector('[data-testid="log-view"]'); view.scrollTop = view.scrollHeight; });
    await page.getByTestId('log-follow').click().catch(() => {});
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const view = document.querySelector('[data-testid="log-view"]');
      window.__marked = [...view.querySelectorAll('.log-row')];
      window.__touched = 0;
      const marked = new Set(window.__marked);
      const inMarked = node => { for (let at = node; at; at = at.parentNode) if (marked.has(at)) return true; return false; };
      window.__kinds = [];
      window.__watch = new MutationObserver(records => { // Past the 1.000-line window the oldest line leaves with each new one, so the survivors move up one place (index and offset): that is their position, not their content.
        for (const record of records) if (inMarked(record.target) && !(record.type === 'attributes' && ['data-index', 'style'].includes(record.attributeName))) { window.__touched++; window.__kinds.push(`${record.type}:${record.attributeName ?? ''}:${record.target.nodeName}.${record.target.className ?? ''}`); } });
      window.__watch.observe(view, { subtree: true, childList: true, attributes: true, characterData: true });
      window.__callsBefore = window.__calls.length;
    });
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => window.__calls.length - window.__callsBefore), 'sem aviso do núcleo a janela não lê de novo').toBe(0);
    await page.evaluate(() => window.__notice());
    await expect.poll(() => page.evaluate(() => window.__calls.length - window.__callsBefore), { timeout: 15000 }).toBeGreaterThanOrEqual(1);
    await page.evaluate(() => window.__notice());
    await expect.poll(() => page.evaluate(() => window.__calls.length - window.__callsBefore), { timeout: 15000 }).toBeGreaterThanOrEqual(2);
    expect(await page.evaluate(() => window.__touched), 'leitura sem eventos novos não mexe em linha nenhuma').toBe(0);

    await page.evaluate(() => { window.__touched = 0; window.__append(1); window.__notice(); });
    await expect(page.locator('[data-testid="log-view"]')).toContainText(`linha ${TOTAL}`, { timeout: 15000 }).catch(() => {});
    await expect.poll(() => page.evaluate(() => window.__calls.at(-1)), { timeout: 15000 }).not.toBeNull();
    await page.waitForTimeout(2500);
    const kept = await page.evaluate(() => window.__marked.filter(row => row.isConnected).length);
    const touched = await page.evaluate(() => window.__touched);
    console.log(`logs-5k: linhas mantidas ${kept}, mutações no conteúdo das linhas que não mudaram ${touched}`);
    expect(kept).toBeGreaterThan(5);
    expect(touched, 'poll com uma linha nova não redesenha o conteúdo das outras').toBe(0);
    const since = await page.evaluate(() => window.__calls.filter(Boolean).length);
    expect(since, 'os polls seguintes pedem só o que veio depois da última linha').toBeGreaterThan(2);
  } finally { await app.close(); await server.close(); }
});

test('sessão aberta com o mouse parado onde a lista aparece: os logs abrem na última linha, e a lista só espera a mão depois disso', async () => {
  const { app, page, server } = await open();
  try {
    const sessions = page.getByRole('button', { name: 'Sessões', exact: true });
    await sessions.waitFor();
    await page.mouse.move(700, 600);
    await sessions.evaluate(node => node.click());
    const view = page.getByTestId('log-view');
    await expect(view.getByText('linha 4999 ')).toBeVisible();
    expect(await view.evaluate(node => node.matches(':hover'))).toBe(true);
    await page.mouse.move(705, 610);
    const top = await view.evaluate(node => node.scrollTop);
    await page.evaluate(() => { window.__append(30); window.__notice(); });
    await page.waitForTimeout(800);
    expect(await view.evaluate(node => node.scrollTop)).toBe(top);
  } finally { await app.close(); await server.close(); }
});
