import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const session = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'STOPPED', status: 'STOPPED' };
const at = n => `2026-01-01T10:00:0${n}.000Z`;
const logs = [
  { id: 'a1', sessionId: session.id, ts: at(1), channel: 'console', severity: 'info', message: 'Driver: idle', count: 3, detail: { serviceWorker: true, times: [at(1), at(2), at(3)] } },
  { id: 'a2', sessionId: session.id, ts: at(4), channel: 'console', severity: 'error', message: 'Falha ao atualizar o cache', detail: { serviceWorker: true } },
  { id: 'a3', sessionId: session.id, ts: at(5), channel: 'http', severity: 'info', message: 'GET 200 /v1/items?page=2 · 12 ms · via service worker', detail: { method: 'GET', host: 'api.example.com', viaServiceWorker: true } },
];

test('linha agrupada do service worker mostra a contagem e expande para as horas; requisição via service worker leva a marca', async () => {
  test.setTimeout(60000);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(([current, entries]) => {
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'session.list') return [current];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') return entries;
      return [];
    } };
  }, [session, logs]);
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    const idle = page.getByRole('button', { name: /Driver: idle/ });
    await expect(idle).toContainText('×3');
    await expect(idle).toContainText('service worker');
    await expect(page.getByRole('button', { name: /via service worker/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Falha ao atualizar o cache/ })).toBeVisible();
    await idle.click();
    await expect(page.getByTestId('sw-times')).toContainText('3 ocorrências');
  } finally { await app.close(); await server.close(); }
});
