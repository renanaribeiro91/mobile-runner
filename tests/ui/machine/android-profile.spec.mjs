import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

// Renderer only: window.runner is a stub, so the device list is a fixture and no emulator is needed.
const repository = { id: 'app', defaultBranch: 'main', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { android: {} }, variants: [] } };
const work = { id: 10, kind: 'work', label: 'Perfil de trabalho', running: true };
const personal = { id: 0, kind: 'personal', label: 'Perfil pessoal', running: true };

async function openNewSession(url, devices) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, devices }) => {
    window.__calls = [];
    window.runner = {
      on: () => () => {},
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'devices.list') return devices;
        if (channel === 'session.plan') return { status: 'READY', planDigest: 'a'.repeat(64), items: [{ id: 'platform', status: 'ok', message: 'Instala e abre em emulator-5554 — Perfil de trabalho.' }] };
        return [];
      },
    };
  }, { repository, devices });
  await page.goto(url);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  const section = page.getByRole('region', { name: 'Nova sessão' });
  await section.getByLabel('Projeto', { exact: true }).selectOption('app');
  await section.getByRole('radio', { name: 'Android' }).check();
  return { app, page, section };
}

test('Nova sessão oferece Trabalho/Pessoal só quando o aparelho tem perfil de trabalho', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const apps = [];
  try {
    const withWork = await openNewSession(url, [{ id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED', profiles: [personal, work] }]);
    apps.push(withWork.app);
    const picker = withWork.section.getByRole('group', { name: 'Instalar no perfil' });
    await expect(picker.getByRole('radio', { name: 'Pessoal' })).toBeChecked();
    await picker.getByRole('radio', { name: 'Trabalho' }).check();
    await withWork.section.locator('.start-bar button').click();
    const plan = await withWork.page.evaluate(() => window.__calls.filter(call => call.channel === 'session.plan').at(-1).payload);
    expect(plan).toMatchObject({ platform: 'android', androidUser: 'work' });

    const onlyPersonal = await openNewSession(url, [{ id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED', profiles: [personal] }]);
    apps.push(onlyPersonal.app);
    await expect(onlyPersonal.section.getByLabel('Aparelho')).toBeVisible();
    await expect(onlyPersonal.section.getByRole('group', { name: 'Instalar no perfil' })).toHaveCount(0);
    await onlyPersonal.section.locator('.start-bar button').click();
    const plain = await onlyPersonal.page.evaluate(() => window.__calls.filter(call => call.channel === 'session.plan').at(-1).payload);
    expect(plain.androidUser).toBeUndefined();
  } finally { await Promise.all(apps.map(app => app.close())); await server.close(); }
});
