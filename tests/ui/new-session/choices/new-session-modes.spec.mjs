import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [] } };
const devices = [{ id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED', physical: false }];

async function open(url) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, devices }) => {
    window.runner = {
      on: () => () => {},
      invoke: async channel => {
        if (channel === 'catalog.list') return [repository];
        if (channel === 'devices.list') return devices;
        if (channel === 'session.plan') return { status: 'BLOCKED', planDigest: null, items: [] };
        if (channel === 'git.branches') return { current: null, branches: [], tags: [], changes: 0 };
        return [];
      },
    };
  }, { repository, devices });
  await page.goto(url);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  return { app, page, section: page.getByRole('region', { name: 'Nova sessão' }) };
}

// Cada escolha diz numa linha o que a separa das outras; a comparação completa fica no guia Live Reload e Branch.
const MODES = [
  ['Desenvolver', 'Sua pasta, com recarga ao salvar.'],
  ['Testar uma branch', 'Uma versão fixa, sem recarga.'],
  ['Instalar o app', 'Abre sem o Runner, sem logs nem tela.'],
];

test('os três modos dizem numa linha o que os separa, igual na web e no celular', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0]);
    app = opened.app;
    const { section } = opened;
    for (const platform of ['Android', 'iPhone', 'Navegador']) {
      // O iPhone só existe num Mac.
      if (!await section.getByRole('radio', { name: platform }).count()) continue;
      await section.getByRole('radio', { name: platform }).check();
      for (const [name, note] of MODES) {
        const card = section.locator('.ns-card').filter({ hasText: name });
        if (name === 'Instalar o app' && platform === 'Navegador') {
          await expect(card).toContainText('Escolha Android');
          continue;
        }
        await expect(card.locator('.ns-card-note'), `${name} em ${platform}`).toHaveText(note);
        await expect(section.getByRole('radio', { name })).toHaveAccessibleDescription(note);
      }
    }
  } finally { await app?.close(); await server.close(); }
});
