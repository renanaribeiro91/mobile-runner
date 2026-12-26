import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 10000 });

const session = { id: '56af34d0-2e10-43c3-be1f-0ee54f759a8d', createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'RUNNING', status: 'RUNNING' };
const long = 'mensagem longa do app que precisa da largura toda da lista '.repeat(8);

async function open(channels) {
  const server = await createServer();
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(({ session, channels, long }) => {
    const start = Date.now() - 60000;
    const events = channels.map((channel, n) => ({ id: `${start + n}-00`, sessionId: session.id, channel, severity: 'info', ts: new Date(start + n).toISOString(),
      message: channel === 'http' ? 'GET 200 /api/itens · 12 ms' : channel === 'build' ? 'repetida' : `${n} ${long}`,
      ...(channel === 'http' ? { detail: { method: 'GET', status: 200, ms: 12, size: 512 } } : {}) }));
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      if (channel === 'session.list') return [session];
      if (channel === 'catalog.list') return [{ id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'logs.query') return payload.since ? [] : events;
      return [];
    } };
  }, { session, channels, long });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  await page.locator('[data-testid="log-view"] .log-line').first().waitFor();
  return { app, page, server };
}

/** Space left between the end of the message and the end of its line, past the line's own padding. */
const unused = (page, text) => page.locator('[data-testid="log-view"] .log-line').filter({ hasText: text }).first().evaluate(line =>
  Math.round(line.getBoundingClientRect().right - parseFloat(getComputedStyle(line).paddingRight) - line.querySelector('.log-message').getBoundingClientRect().right));

test('Logs sem rede na lista: a mensagem usa a largura toda, e a contagem de repetidas continua à direita', async () => {
  const { app, page, server } = await open(['console', 'build', 'build']);
  try {
    expect(await unused(page, '0 mensagem')).toBe(0);
    await expect(page.locator('[data-testid="log-view"] .log-meta')).toHaveText('×2');
    await page.setViewportSize({ width: 500, height: 700 });
    await expect.poll(() => unused(page, '0 mensagem')).toBe(0);
    await expect(page.locator('[data-testid="log-view"] .log-meta')).toBeVisible();
    expect(await page.locator('[data-testid="log-view"] .log-count').evaluate(count => { const box = count.getBoundingClientRect(), line = count.closest('.log-line').getBoundingClientRect(); return box.width > 0 && box.right <= line.right; })).toBe(true);
  } finally { await app.close(); await server.close(); }
});

test('Logs com rede na lista: as colunas da rede continuam; filtrada a rede, a mensagem usa a largura toda', async () => {
  const { app, page, server } = await open(['console', 'http']);
  try {
    await expect(page.getByTestId('log-head')).toContainText('Tamanho');
    await page.getByRole('group', { name: 'Origem' }).getByRole('button', { name: /^App/ }).click();
    await expect(page.getByTestId('log-head')).not.toContainText('Tamanho');
    expect(await unused(page, '0 mensagem')).toBe(0);
  } finally { await app.close(); await server.close(); }
});
