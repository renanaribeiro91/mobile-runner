import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });


const session = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', state: 'STOPPED', status: 'STOPPED', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web' };

test('a lista de Sessões aparece na hora: foi lida em segundo plano, mesmo com o núcleo lento', async () => {
  test.setTimeout(60000);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(session => {
    window.__listCalls = 0;
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'session.list') { window.__listCalls += 1; await new Promise(resolve => setTimeout(resolve, window.__listCalls === 1 ? 1500 : 5000)); return [session]; }
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      return [];
    } };
  }, session);
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await expect.poll(() => page.evaluate(() => window.__listCalls), { timeout: 8000 }).toBe(1);
    await page.waitForTimeout(2000);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible({ timeout: 1000 });
  } finally { await app.close(); await server.close(); }
});
