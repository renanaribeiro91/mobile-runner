import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

const ID = '77777777-7777-4777-8777-777777777777';
const session = { id: ID, repositoryId: 'app', state: 'APP_READY', status: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' };

test('Ambiente: voltar à aba mostra na hora o que o aparelho aceitou; a sessão removida esquece isso', async () => {
  test.setTimeout(150000);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(running => {
    window.__sessions = [running]; window.__slow = false;
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'session.list') return window.__sessions;
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'device.capabilities') { if (window.__slow) await new Promise(resolve => setTimeout(resolve, 6000)); return { state: 'ready', operations: { 'network.offline': { via: 'web' }, 'network.throttle': { via: 'web' }, 'network.reset': { via: 'web' } } }; }
      if (channel === 'device.location') return { reason: 'x' };
      return [];
    } };
  }, session);
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Rede' })).toBeVisible();
    await page.evaluate(() => { window.__slow = true; });
    await page.getByRole('tab', { name: 'Logs', exact: true }).click();
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Rede' })).toBeVisible({ timeout: 1000 });
    // The session goes away and comes back: nothing is kept for it.
    await page.evaluate(() => { window.__sessions = []; });
    await expect(page.getByRole('tab', { name: 'Aparelho e rede', exact: true })).toHaveCount(0, { timeout: 40000 });
    await page.evaluate(running => { window.__sessions = [running]; }, session);
    await expect(page.getByRole('tab', { name: 'Aparelho e rede', exact: true })).toBeVisible({ timeout: 40000 });
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await expect(page.getByText('Lendo o que este aparelho aceita')).toBeVisible();
  } finally { await app.close(); await server.close(); }
});
