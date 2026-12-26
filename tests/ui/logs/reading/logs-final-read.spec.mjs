import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const base = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web' };

async function logQueries(state, notices = 0) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(session => {
    window.__logCalls = 0;
    const handlers = new Set();
    window.__notice = () => { for (const handler of handlers) handler({ event: 'logs.appended', payload: { sessionId: session.id } }); };
    window.runner = { on: handler => { handlers.add(handler); return () => handlers.delete(handler); }, invoke: async channel => {
      if (channel === 'session.list') return [session];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') { window.__logCalls += 1; return []; }
      return [];
    } };
  }, { ...base, state, status: state });
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__logCalls)).toBeGreaterThan(0);
    await page.waitForTimeout(5000);
    const quiet = await page.evaluate(() => window.__logCalls);
    for (let i = 0; i < notices; i++) { await page.evaluate(() => window.__notice()); await page.waitForTimeout(300); }
    return { quiet, total: await page.evaluate(() => window.__logCalls) };
  } finally { await app.close(); await server.close(); }
}

test('sessão parada lê os logs uma vez e para; sessão em execução lê ao abrir e a cada aviso do núcleo', async () => {
  test.setTimeout(90000);
  expect((await logQueries('STOPPED', 2)).total).toBe(1);
  const running = await logQueries('RUNNING', 2);
  expect(running.total, 'cada aviso do núcleo faz uma leitura nova').toBeGreaterThan(running.quiet);
  expect(running.quiet, 'sem aviso, a sessão em execução lê só ao abrir (nada de relógio de 2 s)').toBeLessThanOrEqual(2);
});
