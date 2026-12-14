import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const WEB = '44444444-4444-4444-8444-444444444444';
const shots = path.resolve('.godmode/runs/m4/ambiente');

// The window's own channels are real; the core around them answers like a session whose device accepts the network and the app ops but not the location.
const fakeCore = [
  'import { readFileSync, appendFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'const all = ["network.offline","network.throttle","network.reset","network.wifi","network.data","environment.font_scale","environment.viewport","environment.viewport_reset","system.rotation","system.notification","system.biometric","app.terminate","app.launch","app.clear_data","app.uninstall","app.open_url","permissions.grant","permissions.revoke","permissions.reset","location.set","location.clear"];',
  'const only = { web: ["network.offline","network.throttle","network.reset","environment.viewport","environment.viewport_reset","app.open_url","permissions.grant","permissions.revoke","permissions.reset","location.set","location.clear"],',
  '  android: all, ios: all.filter(key => !["network.wifi","network.data","network.throttle","network.offline","environment.font_scale","environment.viewport","environment.viewport_reset"].includes(key)) };',
  'const reasons = { "network.wifi": "Só no emulador Android.", "environment.font_scale": "O navegador não tem escala de fonte do sistema.", "system.rotation": "O navegador não gira." };',
  'const supported = only[process.env.MR_TEST_PLATFORM]; let calls = 0; let capCalls = 0;',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = []; else if (channel === "settings.get") result = {}; else if (channel === "session.list") { calls += 1; result = data.sessions.map(item => item.live ? { ...item, deviceRequests: item.deviceRequests + calls, deviceLastRequestAt: Date.now(), updatedAt: new Date().toISOString() } : item); } else if (channel === "logs.query") result = [];',
  '  else if (channel === "device.capabilities" && process.env.MR_TEST_MODE === "error") { process.parentPort.postMessage({ id, ok: false, error: { code: "DEVICE_UNREACHABLE" } }); return; }',
  '  else if (channel === "device.capabilities" && process.env.MR_TEST_MODE === "race" && (capCalls += 1) === 1) { setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: { state: "ready", platform: process.env.MR_TEST_PLATFORM, operations: {} } }), 2500); return; }',
  '  else if (channel === "device.capabilities" && process.env.MR_TEST_MODE === "degraded") result = { state: "ready", platform: process.env.MR_TEST_PLATFORM, operations: Object.fromEntries(all.map(key => [key, supported.includes(key) ? { via: process.env.MR_TEST_PLATFORM, ...(key === "network.throttle" ? { degraded: true, reason: "No navegador a lentidão vale só para as requisições do app." } : {}) } : { via: null, reason: "Não aceita." }])) };',
  '  else if (channel === "device.capabilities" && process.env.MR_TEST_MODE === "slow") { setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: { state: "ready", platform: process.env.MR_TEST_PLATFORM, operations: Object.fromEntries(all.map(key => [key, { via: process.env.MR_TEST_PLATFORM }])) } }), 20000); return; }',
  '  else if (channel === "device.capabilities" && process.env.MR_TEST_MODE === "empty") result = { state: "idle" };',
  '  else if (channel === "device.capabilities") result = { state: "ready", platform: process.env.MR_TEST_PLATFORM, operations: Object.fromEntries(all.map(key => [key, supported.includes(key) ? { via: process.env.MR_TEST_PLATFORM } : { via: null, reason: reasons[key] ?? "Este aparelho não aceita." }])) };',
  '  else if (channel === "device.location") result = process.env.MR_TEST_PLATFORM === "android" ? { latitude: -23.5, longitude: -46.6 } : { reason: "O aparelho não informa a posição atual." };',
  '  else if (channel === "device.operate") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify(payload) + "\\n"); result = { ok: true, resumo: "feito" }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function open(platform = 'web', { native = false, mode = '', expectReady = true } = {}) {
  await mkdir(shots, { recursive: true });
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-env-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixture = path.join(dataDir, 'fixture.json');
  const calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(fixture, JSON.stringify({ sessions: [{ id: WEB, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform, ...(native ? { screen: 'interactive', simulator: platform === 'ios', emulator: platform === 'android', live: 'ACTIVE', deviceRequests: 74, device: platform === 'ios' ? 'iPhone-dev' : 'Pixel', deviceOs: platform === 'ios' ? 'iOS 26.5' : 'Android 16' } : {}), createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, MR_TEST_PLATFORM: platform, MR_TEST_MODE: mode, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
  const panel = page.getByTestId('environment-panel');
  if (expectReady) await expect(panel.getByRole('region', { name: 'Rede' })).toBeVisible();
  const sent = async count => {
    await expect.poll(async () => (await readFile(calls, 'utf8')).trim().split('\n').filter(Boolean).length).toBe(count);
    return (await readFile(calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  };
  const close = async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); };
  return { page, panel, sent, close };
}
const steps = list => list.map(item => `${item.kind}.${item.op}`);
const seg = (panel, row) => panel.getByRole('group', { name: row, exact: true });

test('Ambiente, Rede (navegador): Conexão com Sem rede, Lenta e Normal, o ativo marcado, Lenta como 3G; Wi-Fi e dados dizem que o navegador não tem', async () => {
  const { panel, sent, close } = await open();
  try {
    const conexao = seg(panel, 'Conexão');
    await conexao.getByRole('button', { name: 'Sem rede' }).click();
    await expect(panel.getByRole('status')).toHaveText('Conexão: Sem rede');
    await expect(conexao.getByRole('button', { name: 'Sem rede' })).toHaveAttribute('aria-pressed', 'true');
    await conexao.getByRole('button', { name: 'Lenta' }).click();
    await expect(panel.getByRole('status')).toHaveText('Conexão: Lenta');
    await conexao.getByRole('button', { name: 'Normal' }).click();
    const calls = await sent(3);
    expect(steps(calls)).toEqual(['network.offline', 'network.throttle', 'network.reset']);
    expect(calls[0].params).toEqual({ enabled: true });
    await expect(conexao.getByRole('button', { name: 'Lenta' })).toHaveAttribute('title', 'Como 3G');
    for (const row of ['Wi-Fi', 'Dados móveis']) await expect(panel.locator('.env-row').filter({ hasText: row })).toContainText('Não disponível no navegador');
  } finally { await close(); }
});

test('Ambiente, Localização (navegador): latitude e longitude digitadas ou coladas como "lat, long", Aplicar e Remover, pelo mesmo canal do agente; sem cidades fixas', async () => {
  const { page, panel, sent, close } = await open();
  try {
    await expect(panel.getByRole('button', { name: 'São Paulo' })).toHaveCount(0);
    const aplicar = panel.getByRole('button', { name: 'Aplicar', exact: true });
    await expect(aplicar).toBeDisabled();
    await panel.getByLabel('Latitude').fill('-23.5505');
    await panel.getByLabel('Longitude').fill('-46.6333');
    await aplicar.click();
    await expect(panel.getByRole('status')).toHaveText('Localização aplicada');
    await panel.getByLabel('Latitude').focus();
    await page.evaluate(() => document.activeElement.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => '-22.9068, -43.1729' } })));
    await expect(panel.getByLabel('Latitude')).toHaveValue('-22.9068');
    await expect(panel.getByLabel('Longitude')).toHaveValue('-43.1729');
    await panel.getByLabel('Latitude').fill('91');
    await expect(aplicar).toBeDisabled();
    await panel.getByRole('button', { name: 'Remover', exact: true }).click();
    const calls = await sent(2);
    expect(calls[0]).toMatchObject({ kind: 'location', op: 'set', params: { latitude: -23.5505, longitude: -46.6333 } });
    expect(steps(calls)).toEqual(['location.set', 'location.clear']);
  } finally { await close(); }
});

test('Ambiente: Tema e Idioma não existem; no navegador nem Fonte nem Orientação aparecem', async () => {
  const { panel, close } = await open();
  try {
    await expect(panel.getByRole('group', { name: 'Tema', exact: true })).toHaveCount(0);
    await expect(panel.getByLabel('Idioma')).toHaveCount(0);
    await expect(panel.getByRole('region', { name: 'Aparência' })).toHaveCount(0);
    await expect(panel.getByText('Fonte', { exact: true })).toHaveCount(0);
  } finally { await close(); }
});

test('Ambiente, grupos e linhas sem nada que o navegador faça (Simular, Dados do app, Reiniciar) nem aparecem', async () => {
  const { panel, close } = await open();
  try {
    await expect(panel.getByRole('region', { name: 'Simular' })).toHaveCount(0);
    await expect(panel.getByRole('region', { name: 'Dados do app' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Reiniciar' })).toHaveCount(0);
    await expect(panel.getByText('O navegador não gira')).toHaveCount(0);
    await expect(panel.getByRole('region', { name: 'Rede' })).toBeVisible();
  } finally { await close(); }
});

test('Ambiente, Tela: o tamanho do navegador mora aqui, e só aqui', async () => {
  const { page, panel, close } = await open();
  try {
    await expect(panel.getByRole('region', { name: 'Tela' }).getByTestId('viewport-bar')).toBeVisible();
    await expect(page.getByTestId('viewport-bar')).toHaveCount(1);
  } finally { await close(); }
});

test('Ambiente, Permissões (navegador): a permissão é uma escolha da lista do navegador; o link mora na barra do app, não aqui', async () => {
  const { page, panel, sent, close } = await open();
  try {
    const select = panel.getByLabel('Permissão', { exact: true });
    await expect(select.locator('option')).toHaveText(['Localização', 'Notificações', 'Câmera', 'Microfone', 'Área de transferência']);
    await select.selectOption({ label: 'Câmera' });
    await panel.getByRole('button', { name: 'Conceder' }).click();
    await panel.getByRole('button', { name: 'Retirar' }).click();
    await expect(panel.getByLabel('Endereço do link')).toHaveCount(0);
    const calls = await sent(2);
    await panel.getByRole('button', { name: 'Restaurar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restaurar' }).click();
    expect(steps(await sent(3)).at(-1)).toBe('permissions.reset');
    expect(calls[0]).toMatchObject({ kind: 'permissions', op: 'grant', params: { permission: 'camera' } });
    expect(calls[1]).toMatchObject({ kind: 'permissions', op: 'revoke', params: { permission: 'camera' } });
  } finally { await close(); }
});

test('Ambiente, Android: Wi-Fi, dados, fonte, orientação, simulações, reiniciar e apagar dados, com as permissões do Android', async () => {
  const { page, panel, sent, close } = await open('android');
  try {
    await seg(panel, 'Wi-Fi').getByRole('button', { name: 'Desligar' }).click();
    await seg(panel, 'Fonte').getByRole('button', { name: 'Grande' }).click();
    await seg(panel, 'Orientação').getByRole('button', { name: 'Deitado' }).click();
    await panel.getByRole('button', { name: 'Notificação', exact: true }).click();
    await panel.getByRole('button', { name: 'Reiniciar' }).click();
    await panel.getByLabel('Permissão', { exact: true }).selectOption({ label: 'Câmera' });
    await panel.getByRole('button', { name: 'Conceder' }).click();
    await panel.getByRole('button', { name: 'Limpar dados' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Limpar dados' }).click();
    const calls = await sent(8);
    expect(steps(calls)).toEqual(['network.wifi', 'environment.font_scale', 'system.rotation', 'system.notification', 'app.terminate', 'app.launch', 'permissions.grant', 'app.clear_data']);
    expect(calls[6].params).toEqual({ permission: 'android.permission.CAMERA' });
    await expect(panel.getByLabel('Permissão', { exact: true }).locator('option').first()).toHaveText('Câmera');
  } finally { await close(); }
});

test('Ambiente, iPhone: sem Wi-Fi, dados nem rede lenta (o aparelho não tem), com as permissões do iOS', async () => {
  const { panel, close } = await open('ios');
  try {
    const conexao = seg(panel, 'Conexão');
    await expect(conexao.getByRole('button', { name: 'Sem rede' })).toBeDisabled();
    await expect(conexao.getByRole('button', { name: 'Lenta' })).toBeDisabled();
    await expect(panel.locator('.env-row').filter({ hasText: 'Wi-Fi' })).toContainText('Não disponível no iPhone');
    await expect(panel.getByLabel('Permissão', { exact: true }).locator('option').first()).toHaveText('Fotos');
    await expect(panel.getByRole('button', { name: 'Biometria ok' })).toBeVisible();
  } finally { await close(); }
});

test('Ambiente, desenho: o botão tem a altura dos outros da linha, o painel cabe na janela de 1280 e de 420 px e as capturas ficam em ambiente/', async () => {
  for (const platform of ['web', 'android', 'ios']) {
    const { page, panel, close } = await open(platform);
    try {
      const heights = await page.locator('.session-actions').first().evaluate(row => [...row.querySelectorAll(':scope > button, :scope > a, :scope > .env-menu > details > summary')].filter(item => item.getBoundingClientRect().width).map(item => Math.round(item.getBoundingClientRect().height)));
      expect(new Set(heights).size, `alturas da linha de ações: ${heights}`).toBe(1);
      for (const [width, height] of [[1280, 900], [420, 900]]) {
        await page.setViewportSize({ width, height });
        for (const [theme, button] of [['escuro', 'Tema escuro'], ['claro', 'Tema claro']]) {
          await page.getByRole('button', { name: button }).click();
          await page.waitForTimeout(300);
          if (!(await panel.isVisible())) await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
          await expect(panel.getByRole('region', { name: 'Rede' })).toBeVisible();
          const box = await panel.boundingBox();
          expect(box.x, `${platform} ${width}: painel passa da borda esquerda`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width, `${platform} ${width}: painel passa da borda direita`).toBeLessThanOrEqual(width + 1);
          await page.screenshot({ path: path.join(shots, `ambiente-${platform}-${theme}-${width}.png`), fullPage: width < 800 });
        }
      }
    } finally { await close(); }
  }
});

/** Where the panel really is: in the tab, inside the window and on top of what is around it (what the person sees under its top), not under another layer. */
const onTop = async (page, panel) => {
  await panel.scrollIntoViewIfNeeded();
  const box = await panel.boundingBox();
  const size = page.viewportSize();
  const top = await page.evaluate(({ x, y }) => { const found = document.elementFromPoint(x, y); return Boolean(found?.closest('[data-testid="environment-panel"]')); }, { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 60) });
  return { inside: box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width + 1 && box.y + box.height <= size.height + 1, top, box };
};

test('12.10 Ambiente numa sessão nativa ao vivo (com o aparelho na tela) é uma aba visível e dentro da janela, em 1280 e 420 px', async () => {
  for (const platform of ['ios', 'android']) {
    const { page, panel, close } = await open(platform, { native: true });
    try {
      for (const [width, height] of [[1600, 900], [1280, 900], [1100, 800], [900, 800], [760, 800], [700, 800], [420, 900]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(200);
        const found = await onTop(page, panel);
        expect(found.top, `${platform} ${width}: algo cobre o painel`).toBe(true);
        expect(found.box.x, `${platform} ${width}: passa da borda esquerda`).toBeGreaterThanOrEqual(0);
        expect(found.box.x + found.box.width, `${platform} ${width}: passa da borda direita`).toBeLessThanOrEqual(width + 1);
        await page.screenshot({ path: path.join(shots, `ambiente-aberto-${platform}-${width}.png`) });
      }
    } finally { await close(); }
  }
});

test('12.10 a aba Aparelho e rede continua aberta enquanto a sessão ao vivo se atualiza a cada poucos segundos', async () => {
  const { page, panel, close } = await open('ios', { native: true });
  try {
    await page.waitForTimeout(6000);
    await expect(panel).toBeVisible();
    expect((await onTop(page, panel)).top).toBe(true);
  } finally { await close(); }
});

test('12.10 o clique sempre responde: lendo, depois o motivo quando demora, quando falha e quando nada está disponível; sair da aba e voltar lê de novo', async () => {
  test.setTimeout(90000);
  const slow = await open('ios', { native: true, mode: 'slow', expectReady: false });
  try {
    await expect(slow.panel).toBeVisible({ timeout: 1000 });
    await expect(slow.panel.getByRole('status')).toContainText('Lendo o que este aparelho aceita');
    await expect(slow.panel.getByRole('alert')).toContainText('demorou a responder', { timeout: 12000 });
    await expect(slow.panel.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await slow.page.getByRole('tab', { name: 'Logs' }).click();
    await expect(slow.panel).toBeHidden();
    await slow.page.getByRole('tab', { name: 'Aparelho e rede' }).click();
    await expect(slow.panel).toBeVisible();
    await expect(slow.panel.getByRole('status')).toContainText('Lendo o que este aparelho aceita');
  } finally { await slow.close(); }
  const failing = await open('ios', { native: true, mode: 'error', expectReady: false });
  try {
    await expect(failing.panel.getByRole('alert')).toBeVisible();
    await expect(failing.panel.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  } finally { await failing.close(); }
  const empty = await open('ios', { native: true, mode: 'empty', expectReady: false });
  try {
    await expect(empty.panel).toBeVisible();
    await expect(empty.panel.getByRole('status')).toContainText(/não aceita/);
    await expect(empty.panel.getByRole('button', { name: 'Ler de novo' })).toBeVisible();
    await empty.panel.getByRole('button', { name: 'Ler de novo' }).click();
    await expect(empty.panel.getByRole('status')).toContainText(/não aceita/);
  } finally { await empty.close(); }
});

test('8. o que o aparelho aceita só pela metade aparece no painel, com o motivo', async () => {
  const env = await open('web', { mode: 'degraded' });
  try {
    await expect(env.panel.locator('.env-limits').getByText('No navegador a lentidão vale só para as requisições do app.')).toHaveCount(1);
    await expect(env.panel.getByText('No navegador a lentidão vale só para as requisições do app.')).toHaveCount(1);
  } finally { await env.close(); }
});

test('8. voltar rápido à aba não deixa a resposta velha apagar a nova', async () => {
  const env = await open('web', { mode: 'race', expectReady: false });
  try {
    await expect(env.panel).toBeVisible();
    await env.page.getByRole('tab', { name: 'Logs' }).click();
    await expect(env.panel).toBeHidden();
    await env.page.getByRole('tab', { name: 'Aparelho e rede' }).click();
    await expect(env.panel.getByRole('region', { name: 'Rede' })).toBeVisible();
    await env.page.waitForTimeout(3200);
    await expect(env.panel.getByRole('region', { name: 'Rede' })).toBeVisible();
  } finally { await env.close(); }
});

test('Ambiente, Localização: no Android os campos começam na posição que o aparelho informa; no iPhone começam vazios com a dica, sem valor inventado', async () => {
  const android = await open('android');
  try {
    await expect(android.panel.getByLabel('Latitude')).toHaveValue('-23.5');
    await expect(android.panel.getByLabel('Longitude')).toHaveValue('-46.6');
  } finally { await android.close(); }
  const iphone = await open('ios');
  try {
    await expect(iphone.panel.getByText('O aparelho não informa a posição atual.')).toBeVisible();
    await expect(iphone.panel.getByLabel('Latitude')).toHaveValue('');
    await expect(iphone.panel.getByRole('button', { name: 'Aplicar', exact: true })).toBeDisabled();
  } finally { await iphone.close(); }
});

test('Ambiente: o que foi aplicado continua marcado ao trocar de aba e voltar; Desinstalar e Limpar dados avisam cada um o que fazem', async () => {
  const { page, panel, close } = await open('android');
  try {
    const conexao = seg(panel, 'Conexão');
    await conexao.getByRole('button', { name: 'Lenta' }).click();
    await expect(panel.getByRole('status')).toHaveText('Conexão: Lenta');
    await page.getByRole('tab', { name: 'Logs', exact: true }).click();
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await expect(seg(page.getByTestId('environment-panel'), 'Conexão').getByRole('button', { name: 'Lenta' })).toHaveAttribute('aria-pressed', 'true');
    await expect(seg(page.getByTestId('environment-panel'), 'Conexão').getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'false');
    await panel.getByRole('button', { name: 'Desinstalar' }).click();
    await expect(page.getByRole('dialog')).toContainText('remove o app deste aparelho');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await panel.getByRole('button', { name: 'Limpar dados' }).click();
    await expect(page.getByRole('dialog')).toContainText('apaga dados do app');
    await expect(page.getByRole('dialog')).not.toContainText('remove o app');
  } finally { await close(); }
});
