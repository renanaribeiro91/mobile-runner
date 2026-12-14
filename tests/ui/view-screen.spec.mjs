import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from './renderer.mjs';

test.use({ actionTimeout: 5000 });

const platforms = { web: {}, android: {}, ios: {} };
const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms, variants: [] } };
const ok = { available: true };
const devicesOf = {
  android: [
    { id: 'emulator-5554', name: 'Pixel 8', state: 'ATTACHED', view: ok },
    { id: 'R58M123', name: 'Galaxy', state: 'ATTACHED', physical: true, view: ok },
    { id: 'avd:Tablet', name: 'Tablet', state: 'BOOTABLE', view: { available: false, reason: 'Ligue o aparelho para ver a tela.' } },
  ],
  ios: [
    { id: 'A1B2C3D4-0000-4000-8000-000000000001', name: 'iPhone 16 (iOS 18)', state: 'ATTACHED', view: ok },
    { id: 'iphone:0000-AAAA', name: 'iPhone de Bia (USB)', state: 'ATTACHED', physical: true, view: { available: false, reason: 'Para ver a tela do iPhone, inicie uma sessão nele: a imagem aparece assim que o Runner terminar de preparar o controle do aparelho.' } },
  ],
};

// The same button and the same limit line for every kind of device: a table of platform, device and what the person sees.
const cases = [
  ['Android', 'android', 'Pixel 8', true], ['Android', 'android', 'Galaxy', true], ['Android', 'android', 'Tablet', 'Ligue o aparelho para ver a tela.'],
  ['iPhone', 'ios', 'iPhone 16', true], ['iPhone', 'ios', 'iPhone de Bia', 'Para ver a tela do iPhone, inicie uma sessão nele'],
];

for (const [label, platform, name, expected] of cases) {
  test(`Ver tela sem sessão: ${label} ${name}`, async () => {
    const server = await createServer();
    await server.listen();
    const app = await electron.launch({ args: ['tests/ui/blank-window-main.cjs'] });
    try {
      const page = await app.firstWindow();
      await page.addInitScript(({ repository, devicesOf, platforms }) => {
        window.__calls = [];
        window.runner = {
          on: () => () => {},
          invoke: async (channel, payload) => {
            window.__calls.push({ channel, payload });
            if (channel === 'catalog.list') return [repository];
            if (channel === 'git.branches') return { current: { name: 'develop', subject: 's', committedAt: new Date().toISOString(), unpushed: false }, branches: [], tags: [] };
            if (channel === 'session.options') return { stages: { dsv: {} }, platforms, variants: [], contract: { names: { environments: {}, variants: {} }, availability: { '': { dsv: { web: { available: true }, android: { available: true }, ios: { available: true } } } }, requires: [] } };
            if (channel === 'devices.list') return devicesOf[payload.platform];
            if (channel === 'install.list') return { operations: [] };
            return [];
          },
        };
      }, { repository, devicesOf, platforms });
      await page.goto(server.resolvedUrls.local[0]);
      await page.getByRole('button', { name: 'Nova sessão' }).click();
      const section = page.getByRole('region', { name: 'Nova sessão' });
      await section.getByRole('radio', { name: label }).check();
      const select = section.getByLabel('Aparelho', { exact: true });
      const option = (await select.locator('option').allTextContents()).find(text => text.startsWith(name));
      await select.selectOption({ label: option });
      if (expected === true) {
        await section.getByRole('button', { name: 'Ver tela' }).click();
        await expect(section.getByRole('button', { name: 'Fechar tela' })).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'device.view').map(call => call.payload.action))).toContain('start');
        const started = await page.evaluate(() => window.__calls.find(call => call.channel === 'device.view').payload);
        expect(started).toMatchObject({ platform, device: devicesOf[platform].find(item => item.name.startsWith(name)).id, action: 'start' });
        await section.getByRole('button', { name: 'Fechar tela' }).click();
        await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'device.view').map(call => call.payload.action))).toContain('stop');
      } else {
        await expect(section.getByRole('button', { name: 'Ver tela' })).toHaveCount(0);
        await expect(section.getByTestId('view-limit')).toContainText(expected);
      }
    } finally { await app.close(); await server.close(); }
  });
}
