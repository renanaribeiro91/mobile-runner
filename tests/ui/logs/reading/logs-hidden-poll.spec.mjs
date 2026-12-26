import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const session = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'RUNNING', status: 'RUNNING' };

test('os logs só são lidos quando o núcleo avisa; escondida, a janela não lê; ao voltar, lê uma vez na hora', async () => {
  test.setTimeout(90000);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(running => {
    window.__logCalls = 0;
    window.__hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
    const handlers = new Set();
    window.__notice = () => { for (const handler of handlers) handler({ event: 'logs.appended', payload: { sessionId: running.id } }); };
    window.runner = { on: handler => { handlers.add(handler); return () => handlers.delete(handler); }, invoke: async channel => {
      if (channel === 'session.list') return [running];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') { window.__logCalls += 1; return []; }
      return [];
    } };
  }, session);
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__logCalls)).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const quietAt = await page.evaluate(() => window.__logCalls);
    await page.waitForTimeout(4000);
    expect(await page.evaluate(() => window.__logCalls), 'sem aviso do núcleo não há leitura').toBe(quietAt);
    await page.evaluate(() => window.__notice());
    await expect.poll(() => page.evaluate(() => window.__logCalls)).toBeGreaterThan(quietAt);
    await page.evaluate(() => { window.__hidden = true; });
    const hiddenAt = await page.evaluate(() => window.__logCalls);
    await page.evaluate(() => window.__notice());
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => window.__logCalls)).toBe(hiddenAt);
    await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await expect.poll(() => page.evaluate(() => window.__logCalls)).toBeGreaterThan(hiddenAt);
  } finally { await app.close(); await server.close(); }
});

test('com outra aba na frente os logs não leem nem renderizam; ao voltar, as linhas seguem inteiras e a leitura continua do último id', async () => {
  test.setTimeout(90000);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(running => {
    window.__logCalls = []; 
    const make = n => ({ id: `${n.toString(36).padStart(9, '0')}-00`, sessionId: running.id, ts: new Date(1e12 + n).toISOString(), channel: 'console', severity: 'info', message: `linha ${n}` });
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      if (channel === 'session.list') return [running];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') { window.__logCalls.push(payload.since ?? null); return payload.since ? [] : Array.from({ length: 200 }, (_, n) => make(n)); }
      return [];
    } };
  }, { ...session, state: 'APP_READY', status: 'APP_READY' });
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByTestId('log-view').locator('.log-row').first()).toBeVisible();
    const height = () => page.getByTestId('log-view').evaluate(view => view.scrollHeight);
    const full = await height();
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    const calls = await page.evaluate(() => window.__logCalls.length);
    await page.waitForTimeout(5000);
    expect(await page.evaluate(() => window.__logCalls.length)).toBe(calls);
    await page.getByRole('tab', { name: 'Logs', exact: true }).click();
    await expect(page.getByTestId('log-view').locator('.log-row').first()).toBeVisible();
    expect(await height()).toBe(full);
    await expect.poll(() => page.evaluate(() => window.__logCalls.length)).toBeGreaterThan(calls);
    expect(await page.evaluate(() => window.__logCalls.at(-1))).toBe(`${(199).toString(36).padStart(9, '0')}-00`);
  } finally { await app.close(); await server.close(); }
});
