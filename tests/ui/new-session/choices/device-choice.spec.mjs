import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {}, prd: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [] } };
const phone = { id: '00008110-001A2B3C4D5E601E', name: 'iPhone de testes', state: 'ATTACHED', physical: true };
const simulator = { id: '788C7908-391F-414D-A247-5862C9FFFE5B', name: 'iPhone-dev (iOS 26.5)', state: 'ATTACHED', physical: false };

test('o aparelho escolhido continua escolhido ao mudar ambiente, receber catalog.changed e ao sumir da lista, e chega à intenção', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
    const page = await app.firstWindow();
    await page.addInitScript(({ repository, phone, simulator }) => {
      window.__calls = []; window.__listeners = []; window.__devices = [simulator, phone];
      window.runner = {
        on: listener => { window.__listeners.push(listener); return () => {}; },
        invoke: async (channel, payload) => {
          window.__calls.push({ channel, payload });
          if (channel === 'catalog.list') return [repository];
          if (channel === 'devices.list') return window.__devices;
          if (channel === 'session.plan') return { status: 'BLOCKED', planDigest: null, items: [] };
          if (channel === 'git.branches') return { current: null, branches: [], tags: [], changes: 0 };
          return [];
        },
      };
    }, { repository, phone, simulator });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Nova sessão' }).click();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    if (!await section.getByRole('radio', { name: 'iPhone' }).count()) test.skip(true, 'O iPhone só existe num Mac.');
    await section.getByRole('radio', { name: 'iPhone' }).check();
    const select = section.getByLabel('Aparelho');
    await select.selectOption(phone.id);
    const emit = event => page.evaluate(event => { for (const listener of window.__listeners) listener({ event }); }, event);
    await emit('catalog.changed');
    await emit('devices.changed');
    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await expect(select).toHaveValue(phone.id);
    // Outra plataforma e de volta, como numa sessão nova: o aparelho escolhido da última vez volta sozinho, separado dos simuladores.
    await section.getByRole('radio', { name: 'Android' }).check();
    await section.getByRole('radio', { name: 'iPhone' }).check();
    await expect(select).toHaveValue(phone.id);
    await expect(select.locator('optgroup').first()).toHaveAttribute('label', 'iPhone de verdade');
    await expect(section.getByRole('complementary', { name: 'Resumo' })).toContainText('iPhone de testes');
    // A lista relida sem o iPhone (travado, em outra rede): a escolha fica, dita como indisponível; nunca vira outro aparelho.
    await page.evaluate(simulator => { window.__devices = [simulator]; }, simulator);
    await emit('devices.changed');
    await expect(select.locator('option:checked')).toHaveText(/indisponível/);
    await expect(select).toHaveValue(phone.id);
    await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'session.match').map(call => call.payload.device).pop())).toBe(phone.id);
  } finally { await app?.close(); await server.close(); }
});
