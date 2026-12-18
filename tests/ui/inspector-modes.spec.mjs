import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from './renderer.mjs';

test.use({ actionTimeout: 8000 });

const ID = { web: '11111111-1111-4111-8111-111111111111', android: '22222222-2222-4222-8222-222222222222', ios: '33333333-3333-4333-8333-333333333333' };
const repository = { id: 'loja', checkoutPath: '/work/loja', defaultBranch: 'main', manifest: { displayName: 'loja', stages: { dsv: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [] } };

async function open(platform) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const session = { id: ID[platform], repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform, createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 };
  await page.addInitScript(({ session, repository }) => {
    window.__calls = [];
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      window.__calls.push(channel);
      if (channel === 'catalog.list') return [repository];
      if (channel === 'session.list') return [session];
      if (channel === 'inspector.open') return { url: 'http://127.0.0.1:1/', via: 'agent' };
      // The core says so itself when it could not list the HttpOnly cookies (an iPhone off the cable): only then the notice shows.
      if (channel === 'inspector.storage') return payload.action === 'databases' ? { databases: [] } : { items: [{ name: 'sid', value: 'x' }], ...(payload.kind === 'cookies' && session.platform === 'ios' ? { note: 'Estes são os cookies que o JavaScript da página alcança. Para ver também os HttpOnly, conecte o iPhone ao Mac pelo cabo.' } : {}) };
      if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
      return [];
    } };
  }, { session, repository });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
  return { app, page, server };
}

test('Desempenho mede em todo modo, no iPhone e no Simulador também, sem aviso de limite', async () => {
  for (const platform of ['ios', 'web', 'android']) {
    const { app, page, server } = await open(platform);
    try {
      await page.getByRole('tab', { name: 'Desempenho' }).click();
      await expect.poll(() => page.evaluate(() => window.__calls.includes('inspector.performance'))).toBe(true);
      await expect(page.getByText('Neste aparelho a página é lida pelo agente do Live Reload')).toHaveCount(0);
      await expect(page.getByTestId('inspector-notice-performance')).toHaveCount(0);
    } finally { await app.close(); await server.close(); }
  }
});

test('Armazenamento no iPhone avisa nos Cookies, com o que fazer, quando os HttpOnly não puderam ser listados; no Android não avisa', async () => {
  for (const [platform, shown] of [['ios', true], ['android', false]]) {
    const { app, page, server } = await open(platform);
    try {
      await page.getByRole('tab', { name: 'Inspetor' }).click();
      await page.getByRole('tab', { name: 'Armazenamento', exact: true }).click();
      await page.getByRole('button', { name: 'Cookies' }).click();
      await expect(page.getByTestId('inspector-notice-storage-cookies')).toHaveCount(shown ? 1 : 0);
      if (shown) await expect(page.getByTestId('inspector-notice-storage-cookies')).toContainText('conecte o iPhone ao Mac pelo cabo');
    } finally { await app.close(); await server.close(); }
  }
});

test('Armazenamento no navegador explica na própria árvore que SQLite não existe lá e o que usar', async () => {
  const { app, page, server } = await open('web');
  try {
    await page.getByRole('tab', { name: 'Inspetor' }).click();
    await page.getByRole('tab', { name: 'Armazenamento', exact: true }).click();
    await expect(page.getByText('O navegador não tem arquivos de banco do app. Use o IndexedDB.')).toBeVisible();
  } finally { await app.close(); await server.close(); }
});
