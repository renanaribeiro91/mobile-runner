import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

// Renderer only: window.runner is a stub with a device list that creating and deleting really change, so no emulator is needed.
const repository = { id: 'app', defaultBranch: 'main', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { android: {}, ios: {} }, variants: [] } };
const android = { models: [
  { id: 'pixel_9', name: 'Pixel 9', family: 'Pixel', systems: ['img-35', 'img-34'] }, { id: 'pixel_8', name: 'Pixel 8', family: 'Pixel', systems: ['img-35', 'img-34'] },
  { id: 'pixel_tablet', name: 'Pixel Tablet', family: 'Tablets', systems: ['img-35', 'img-34'] }],
  systems: [{ id: 'img-35', name: 'Android 15 (API 35) · Google APIs' }, { id: 'img-34', name: 'Android 14 (API 34) · Google APIs' }] };
const ios = { models: [
  { id: 'type-17', name: 'iPhone 17 Pro', family: 'iPhone', size: '402 × 874', systems: ['rt-26'] }, { id: 'type-ipad', name: 'iPad mini (A17 Pro)', family: 'iPad', size: '744 × 1133', systems: ['rt-26', 'rt-18'] }],
  systems: [{ id: 'rt-26', name: 'iOS 26.5' }, { id: 'rt-18', name: 'iOS 18.1' }] };

async function open(url, { platform = 'android', devices = [], choices = {}, createDelay = false, failCreate = 0 } = {}) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, devices, choices, createDelay, failCreate }) => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh) Electron' });
    window.__calls = []; window.__devices = devices; window.__failCreate = failCreate; window.__release = null;
    const fail = code => { throw new Error(JSON.stringify({ code, prerequisites: [] })); };
    window.runner = {
      on: () => () => {},
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'devices.list') return window.__devices.map(device => ({ ...device }));
        if (channel === 'devices.models') { const found = choices[payload.platform]; return found ?? fail('CORE_FAILURE'); }
        if (channel === 'devices.create') {
          if (createDelay) await new Promise(resolve => { window.__release = resolve; });
          if (window.__failCreate > 0) { window.__failCreate -= 1; fail('DEVICE_CREATE_FAILED'); }
          const same = window.__devices.filter(device => device.name.startsWith('criado-' + payload.model)).length;
          const name = same ? `criado-${payload.model}-${same + 1}` : `criado-${payload.model}`;
          const device = { id: payload.platform === 'ios' ? `UDID-${name}` : `avd:${name}`, name, state: 'BOOTABLE', created: true };
          window.__devices = [...window.__devices, device];
          return { id: device.id, name };
        }
        if (channel === 'devices.delete') { window.__devices = window.__devices.filter(device => device.id !== payload.device); return { id: payload.device }; }
        return [];
      },
    };
  }, { repository, devices, choices, createDelay, failCreate });
  await page.goto(url);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  const section = page.getByRole('region', { name: 'Nova sessão' });
  await section.getByLabel('Projeto', { exact: true }).selectOption('app');
  await section.getByRole('radio', { name: platform === 'ios' ? 'iPhone' : 'Android' }).check();
  const calls = channel => page.evaluate(name => window.__calls.filter(call => call.channel === name).map(call => call.payload), channel);
  return { app, page, section, calls };
}

let server, url;
test.beforeAll(async () => { server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } }); await server.listen(); url = server.resolvedUrls.local[0]; });
test.afterAll(async () => { await server.close(); });

const other = { id: 'emulator-5554', name: 'emulator-5554', state: 'ATTACHED' };

test('Criar aparelho no Android: escolhe modelo e sistema, o Runner cria e o aparelho já vem escolhido na lista', async () => {
  const { app, page, section, calls } = await open(url, { devices: [other], choices: { android: android } });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await expect(dialog.getByLabel('Modelo')).toHaveValue('pixel_9');
    await expect(dialog.locator('optgroup[label="Pixel"] option')).toHaveText(['Pixel 9', 'Pixel 8']);
    await expect(dialog.locator('optgroup[label="Tablets"] option')).toHaveText(['Pixel Tablet']);
    await expect(dialog.getByLabel('Sistema')).toHaveValue('img-35');
    await dialog.getByLabel('Modelo').selectOption('pixel_8');
    await dialog.getByLabel('Sistema').selectOption('img-34');
    await dialog.getByRole('button', { name: 'Criar aparelho' }).click();
    await expect(dialog).toBeHidden();
    expect(await calls('devices.create')).toEqual([{ platform: 'android', model: 'pixel_8', system: 'img-34' }]);
    const select = section.getByLabel('Aparelho', { exact: true });
    await expect(select).toHaveValue('avd:criado-pixel_8');
    await expect(select.locator('option')).toContainText(['Automático', 'emulator-5554 (conectado)', 'criado-pixel_8 (liga sozinho)']);
  } finally { await app.close(); }
});

test('Criar aparelho no iPhone: o tamanho de tela aparece e o sistema só oferece o que o modelo roda', async () => {
  const { app, page, section, calls } = await open(url, { platform: 'ios', devices: [{ id: 'AAAA', name: 'iPhone 16 (iOS 26.5)', state: 'BOOTABLE' }], choices: { ios } });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await expect(dialog.locator('optgroup[label="iPhone"] option')).toHaveText(['iPhone 17 Pro (402 × 874)']);
    await expect(dialog.locator('optgroup[label="iPad"] option')).toHaveText(['iPad mini (A17 Pro) (744 × 1133)']);
    await expect(dialog.getByLabel('Sistema').locator('option')).toHaveText(['iOS 26.5']);
    await dialog.getByLabel('Modelo').selectOption('type-ipad');
    await expect(dialog.getByLabel('Sistema').locator('option')).toHaveText(['iOS 26.5', 'iOS 18.1']);
    await dialog.getByLabel('Sistema').selectOption('rt-18');
    await dialog.getByLabel('Modelo').selectOption('type-17');
    await expect(dialog.getByLabel('Sistema')).toHaveValue('rt-26');
    await dialog.getByRole('button', { name: 'Criar aparelho' }).click();
    await expect(dialog).toBeHidden();
    expect(await calls('devices.create')).toEqual([{ platform: 'ios', model: 'type-17', system: 'rt-26' }]);
  } finally { await app.close(); }
});

test('duplo clique em Criar aparelho cria um só', async () => {
  const { app, page, section, calls } = await open(url, { devices: [other], choices: { android }, createDelay: true });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await dialog.getByRole('button', { name: 'Criar aparelho' }).dblclick();
    await expect(dialog.getByRole('button', { name: 'Criando…' })).toBeDisabled();
    await expect.poll(async () => (await calls('devices.create')).length).toBe(1);
    await page.evaluate(() => window.__release());
    await expect(dialog).toBeHidden();
    expect(await calls('devices.create')).toHaveLength(1);
  } finally { await app.close(); }
});

test('cancelar no meio: o aparelho que terminou de ser criado aparece na lista, sem tomar a escolha da pessoa', async () => {
  const { app, page, section, calls } = await open(url, { devices: [other], choices: { android }, createDelay: true });
  try {
    await section.getByLabel('Aparelho', { exact: true }).selectOption('emulator-5554');
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await dialog.getByRole('button', { name: 'Criar aparelho' }).click();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await page.evaluate(() => window.__release());
    await expect(section.getByLabel('Aparelho', { exact: true }).locator('option')).toContainText(['Automático', 'emulator-5554 (conectado)', 'criado-pixel_9 (liga sozinho)']);
    await expect(section.getByLabel('Aparelho', { exact: true })).toHaveValue('emulator-5554');
    expect(await calls('devices.create')).toHaveLength(1);
  } finally { await app.close(); }
});

test('criar o mesmo modelo e sistema duas vezes dá dois aparelhos, cada um com o seu nome', async () => {
  const { app, page, section } = await open(url, { devices: [other], choices: { android } });
  try {
    for (const times of [1, 2]) {
      await section.getByRole('button', { name: 'Criar aparelho' }).click();
      await page.getByRole('dialog', { name: 'Criar aparelho' }).getByRole('button', { name: 'Criar aparelho' }).click();
      await expect(section.getByLabel('Aparelho', { exact: true })).toHaveValue(times === 1 ? 'avd:criado-pixel_9' : 'avd:criado-pixel_9-2');
    }
    await expect(section.getByLabel('Aparelho', { exact: true }).locator('option')).toContainText(['Automático', 'emulator-5554 (conectado)', 'criado-pixel_9 (liga sozinho)', 'criado-pixel_9-2 (liga sozinho)']);
  } finally { await app.close(); }
});

test('criar que falha mostra o motivo na própria janela, que continua aberta, e tentar de novo funciona', async () => {
  const { app, page, section, calls } = await open(url, { devices: [other], choices: { android }, failCreate: 1 });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await dialog.getByRole('button', { name: 'Criar aparelho' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('O Runner não conseguiu criar o aparelho. Confira o espaço em disco e tente de novo.');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Criar aparelho' }).click();
    await expect(dialog).toBeHidden();
    expect(await calls('devices.create')).toHaveLength(2);
    await expect(section.getByLabel('Aparelho', { exact: true })).toHaveValue('avd:criado-pixel_9');
  } finally { await app.close(); }
});

test('lista vazia: o aviso oferece Criar aparelho e o aparelho criado passa a aparecer', async () => {
  const { app, page, section } = await open(url, { devices: [], choices: { android } });
  try {
    await expect(section.getByText('Nenhum aparelho disponível.')).toBeVisible();
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    await page.getByRole('dialog', { name: 'Criar aparelho' }).getByRole('button', { name: 'Criar aparelho' }).click();
    await expect(section.getByLabel('Aparelho', { exact: true })).toHaveValue('avd:criado-pixel_9');
    await expect(section.getByText('Nenhum aparelho disponível.')).toHaveCount(0);
  } finally { await app.close(); }
});

test('sem sistema Android instalado: a janela diz isso, oferece instalar o emulador e verifica de novo', async () => {
  const choices = { android: { models: [], systems: [], need: 'android-emulator' } };
  const { app, page, section, calls } = await open(url, { devices: [other], choices });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await expect(dialog).toContainText('Nenhum sistema Android está instalado. Instale o emulador para criar aparelhos.');
    await expect(dialog.getByRole('button', { name: 'Instalar emulador Android' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Criar aparelho' })).toBeDisabled();
    const before = (await calls('devices.models')).length;
    await dialog.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect.poll(async () => (await calls('devices.models')).length).toBe(before + 1);
    expect(await calls('devices.create')).toEqual([]);
  } finally { await app.close(); }
});

test('não ler os modelos: a janela mostra a causa e Tentar de novo lê outra vez', async () => {
  const { app, page, section, calls } = await open(url, { devices: [other], choices: {} });
  try {
    await section.getByRole('button', { name: 'Criar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Criar aparelho' });
    await expect(dialog.getByRole('alert')).toContainText('Tentar de novo');
    await expect(dialog.getByRole('button', { name: 'Criar aparelho' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect.poll(async () => (await calls('devices.models')).length).toBe(2);
  } finally { await app.close(); }
});

test('Apagar aparelho: só nos que o Runner criou, desligados, e depois de confirmar', async () => {
  const mine = { id: 'avd:criado-pixel_8', name: 'criado-pixel_8', state: 'BOOTABLE', created: true };
  const running = { id: 'emulator-5556', name: 'criado-pixel_7', state: 'ATTACHED', created: true };
  const { app, page, section, calls } = await open(url, { devices: [other, mine, running], choices: { android } });
  try {
    const select = section.getByLabel('Aparelho', { exact: true });
    await select.selectOption('emulator-5554');
    await expect(section.getByRole('button', { name: 'Apagar aparelho' })).toHaveCount(0);
    await select.selectOption('emulator-5556');
    await expect(section.getByRole('button', { name: 'Apagar aparelho' })).toBeDisabled();
    await select.selectOption('avd:criado-pixel_8');
    await section.getByRole('button', { name: 'Apagar aparelho' }).click();
    const dialog = page.getByRole('dialog', { name: 'Apagar criado-pixel_8?' });
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(await calls('devices.delete')).toEqual([]);
    await section.getByRole('button', { name: 'Apagar aparelho' }).click();
    await dialog.getByRole('button', { name: 'Apagar aparelho' }).click();
    await expect(dialog).toBeHidden();
    expect(await calls('devices.delete')).toEqual([{ platform: 'android', device: 'avd:criado-pixel_8' }]);
    await expect(select.locator('option')).toContainText(['Automático', 'emulator-5554 (conectado)', 'criado-pixel_7 (conectado)']);
    await expect(select).toHaveValue('');
  } finally { await app.close(); }
});
