import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const SESSION = '33333333-3333-4333-8333-333333333333';
const WIDTH = 270, HEIGHT = 585;

function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT, 90);
  for (let y = 0; y < HEIGHT; y++) rows[y * (WIDTH * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// A core that only answers the screen and records what the window asks of the device; `restartMs` is how long the emulator takes to come back.
const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let window = data.window;',
  'const note = (channel, payload) => appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n");',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "logs.query") result = [];',
  '  else if (channel === "device.stream" && payload.action === "start") {',
  '    note(channel, payload);',
  '    const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  '    setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); send({ kind: "image", data: Buffer.from(data.png, "base64") }); }, 100);',
  '  } else if (channel === "device.capabilities") result = { ...data.control, ...(data.window ? { window } : {}) };',
  '  else if (channel === "device.closeOutside") {',
  '    note(channel, payload);',
  '    if (data.platform === "android" && !payload.restart) { process.parentPort.postMessage({ id, ok: false, error: { code: "DEVICE_CLOSE_RESTART_REQUIRED", prerequisites: [] } }); return; }',
  '    window = { outside: false, closeOutside: false, openOutside: true, restart: false };',
  '    result = payload.restart ? { closed: true, restarted: true } : { closed: true };',
  '  } else if (channel === "device.startOver") { note(channel, payload); setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: { started: true } }), 300); return; }',
  '  else if (channel === "device.restartDevice") { note(channel, payload); result = { restarted: true }; if (data.reconnects) setTimeout(() => process.parentPort.postMessage({ event: "device.reconnected", payload: { sessionId: payload.sessionId } }), 300); }',
  '  else if (channel === "artifact.screenshot") note(channel, payload);',
  '  else if (channel === "device.openOutside") {',
  '    note(channel, payload);',
  '    if (data.openFails) { process.parentPort.postMessage({ id, ok: false, error: { code: "DEVICE_OPEN_FAILED", prerequisites: [] } }); return; }',
  '    if (data.platform === "android" && !payload.restart && !data.hasWindow) { process.parentPort.postMessage({ id, ok: false, error: { code: "DEVICE_RESTART_REQUIRED", prerequisites: [] } }); return; }',
  '    if (data.platform === "android" && !payload.restart) { process.parentPort.postMessage({ id, ok: true, result: { opened: true, alreadyOpen: true } }); return; }',
  '    setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: payload.restart ? { opened: true, restarted: true } : { opened: true } }), data.restartMs ?? 0);',
  '    return;',
  '  }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function start({ platform, restartMs = 0, openFails = false, hasWindow = false, reconnects = false, window = null, control = { state: 'ready' }, session = {} }) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-outside-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json'), calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(fixtureFile, JSON.stringify({ platform, hasWindow, reconnects, restartMs, openFails, window, control, width: WIDTH, height: HEIGHT, png: phonePng().toString('base64'),
    sessions: [{ id: SESSION, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform, createdAt: new Date().toISOString(), device: platform === 'android' ? 'Pixel 8 (mobile-runner-pixel_8-api35)' : 'iPhone 17 Pro', screen: 'interactive',
      emulator: platform === 'android', simulator: platform === 'ios', readiness: 'APP_LAUNCHED', artifact: { name: 'app.apk', kind: 'apk', sha256: 'a'.repeat(64), bytes: 1, appId: 'com.exemplo.app', signature: 'x' }, ...session }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const all = async () => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { page,
    called: async channel => (await all()).filter(call => call.channel === channel).map(call => call.payload),
    opened: async () => (await all()).filter(call => call.channel === 'device.openOutside').map(call => call.payload),
    streams: async () => (await all()).filter(call => call.channel === 'device.stream' && call.payload.action === 'start').length,
    close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('Simulador: Abrir fora do Runner abre direto, sem pergunta e sem reiniciar a imagem', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios' });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await expect.poll(runner.streams).toBe(1);
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    await expect.poll(runner.opened).toEqual([{ sessionId: SESSION }]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await runner.streams()).toBe(1);
  } finally { await runner.close(); }
});

test('emulador: Abrir fora do Runner avisa que reinicia e que o app é instalado de novo; cancelar não faz nada', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android' });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    const dialog = page.getByRole('dialog', { name: 'Abrir fora do Runner?' });
    await expect(dialog).toContainText('O emulador vai reiniciar com janela; a sessão reinstala o app.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await runner.opened()).toEqual([{ sessionId: SESSION }, { sessionId: SESSION }]);
    expect((await runner.opened()).some(payload => payload.restart)).toBe(false);
  } finally { await runner.close(); }
});

test('emulador que já tem janela: avisa e não pergunta nem reinicia', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android', hasWindow: true });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    await expect(page.getByText('O emulador já tem uma janela própria.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await runner.opened()).toEqual([{ sessionId: SESSION }]);
  } finally { await runner.close(); }
});

test('emulador: confirmar reinicia uma vez só mesmo com dois cliques, avisa o que acontece e a imagem volta', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android', restartMs: 1500 });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await expect.poll(runner.streams).toBe(1);
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Reiniciar com janela' });
    await confirm.dblclick();
    await expect(page.getByText('Reiniciando o emulador com janela…')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toBeDisabled();
    await expect.poll(runner.opened).toEqual([{ sessionId: SESSION }, { sessionId: SESSION, restart: true }]);
    await expect.poll(runner.streams).toBe(2);
    await expect(page.getByText('Reiniciando o emulador com janela…')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toBeEnabled();
    expect(await runner.opened()).toHaveLength(2);
  } finally { await runner.close(); }
});

test('Abrir fora do Runner que falha mostra o motivo em frase de produto e deixa tentar de novo', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', openFails: true });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    await expect(page.getByText('Não foi possível abrir o aparelho fora do Runner. Tente de novo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toBeEnabled();
    await page.getByRole('button', { name: 'Abrir fora do Runner' }).click();
    await expect.poll(async () => (await runner.opened()).length).toBe(2);
  } finally { await runner.close(); }
});

const outside = { outside: true, closeOutside: true, openOutside: false, restart: false };

test('Simulador aberto fora: aparece Fechar a janela, com dica do que acontece, e fecha direto sem pergunta', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', window: outside });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    const close = page.getByRole('button', { name: 'Fechar a janela' });
    await expect(close).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toHaveCount(0);
    await close.hover();
    await expect(page.getByRole('tooltip').first()).toContainText('e todas as janelas dele, inclusive as de outros simuladores abertos');
    await expect(page.getByRole('tooltip').first()).toContainText('continuam ligados e só perdem a janela');
    await close.click();
    await expect.poll(() => runner.called('device.closeOutside')).toEqual([{ sessionId: SESSION }]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toBeVisible();
  } finally { await runner.close(); }
});

test('emulador com janela: Trazer de volta para o Runner pergunta, avisa o que acontece e reinicia uma vez só', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android', window: outside, restartMs: 500 });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    const back = page.getByRole('button', { name: 'Trazer de volta para o Runner' });
    await back.hover();
    await expect(page.getByRole('tooltip').first()).toContainText('reinicia sem janela, o que leva alguns segundos, e o app abre de novo');
    await expect(page.getByRole('tooltip').first()).toContainText('A sessão, os logs e o Live Reload continuam');
    await back.click();
    const dialog = page.getByRole('dialog', { name: 'Trazer de volta para o Runner?' });
    await expect(dialog).toContainText('O emulador vai reiniciar sem janela e o app abre de novo.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await back.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reiniciar sem janela' }).dblclick();
    await expect.poll(() => runner.called('device.closeOutside')).toEqual([{ sessionId: SESSION }, { sessionId: SESSION }, { sessionId: SESSION, restart: true }]);
    await expect.poll(runner.streams).toBe(2);
    await expect(page.getByRole('button', { name: 'Abrir fora do Runner' })).toBeVisible();
  } finally { await runner.close(); }
});

test('Começar do zero tem dica completa, confirma e roda uma vez', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android' });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    const start = page.getByRole('button', { name: 'Começar do zero' });
    await start.hover();
    await expect(page.getByRole('tooltip').first()).toContainText('Apaga o login e os dados do app neste aparelho, instala de novo o app desta sessão e abre');
    await start.click();
    const dialog = page.getByRole('dialog', { name: 'Começar do zero?' });
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(await runner.called('device.startOver')).toEqual([]);
    await start.click();
    await dialog.getByRole('button', { name: 'Começar do zero' }).dblclick();
    await expect(page.getByText('O app foi instalado de novo e abriu.')).toBeVisible();
    expect(await runner.called('device.startOver')).toEqual([{ sessionId: SESSION }]);
  } finally { await runner.close(); }
});

test('Começar do zero não existe sem app instalado pela sessão', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', session: { artifact: undefined } });
  try {
    await expect(runner.page.getByTestId('device-screen')).toBeVisible();
    await expect(runner.page.getByRole('button', { name: 'Começar do zero' })).toHaveCount(0);
  } finally { await runner.close(); }
});

test('aparelho desconectado: um aviso só; o emulador fechado pelo X oferece Ligar o aparelho de novo e, quando o núcleo avisa que voltou, a janela diz', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'android', reconnects: true, control: { state: 'failed', code: 'WDA_SERVICE_INTERRUPTED' }, session: { appStatus: 'DEVICE_LOST' } });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-lost')).toContainText('Aparelho desconectado');
    await expect(page.getByTestId('control-status')).toHaveCount(0);
    await expect(page.getByTestId('device-lost').getByRole('button')).toHaveText('Ligar o aparelho de novo');
    await page.getByTestId('device-lost').getByRole('button').hover();
    await expect(page.getByRole('tooltip').first()).toContainText('Leva alguns segundos; o app abre outra vez e a sessão, os logs e o Live Reload continuam');
    await page.getByTestId('device-lost').getByRole('button').dblclick();
    await expect.poll(() => runner.called('device.restartDevice')).toEqual([{ sessionId: SESSION }]);
    await expect(page.getByText('O aparelho voltou.')).toBeVisible();
  } finally { await runner.close(); }
});

test('Simulador desligado: oferece a mesma ação do emulador, Ligar o aparelho de novo, e o aviso de controle não aparece junto', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', control: { state: 'failed', code: 'WDA_SERVICE_INTERRUPTED' }, session: { appStatus: 'DEVICE_LOST' } });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-lost')).toContainText('ligue o aparelho de novo');
    await expect(page.getByTestId('device-lost').getByRole('button')).toHaveText('Ligar o aparelho de novo');
    await page.getByTestId('device-lost').getByRole('button').click();
    await expect.poll(() => runner.called('device.restartDevice')).toEqual([{ sessionId: SESSION }]);
    await expect(page.getByTestId('control-status')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('iPhone físico desconectado: o aviso pede para reconectar o aparelho, sem botão de religar', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', control: { state: 'failed', code: 'WDA_SERVICE_INTERRUPTED' }, session: { appStatus: 'DEVICE_LOST', simulator: false } });
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-lost')).toContainText('reconecte o aparelho');
    await expect(page.getByTestId('device-lost').getByRole('button')).toHaveCount(0);
    await expect(page.getByTestId('control-status')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('a sessão não mostra a imagem da primeira tela, nem rodando nem parada', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios', session: { screen: undefined, hasScreenshot: true } });
  const { page } = runner;
  try {
    await expect(page.getByTestId('session-space')).toBeVisible();
    await expect(page.locator('img[alt^="Primeira tela"]')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(await runner.called('artifact.screenshot')).toEqual([]);
  } finally { await runner.close(); }
});

test('Abrir fora do Runner tem dica completa no emulador e no Simulador', async () => {
  test.setTimeout(90000);
  for (const [platform, text] of [['android', 'reinicia com janela, o que leva alguns segundos, e o app abre de novo; a sessão, os logs e o Live Reload continuam'], ['ios', 'O aparelho e a sessão continuam como estão']]) {
    const runner = await start({ platform });
    try {
      await expect(runner.page.getByTestId('device-screen')).toBeVisible();
      await runner.page.getByRole('button', { name: 'Abrir fora do Runner' }).hover();
      await expect(runner.page.getByRole('tooltip').first()).toContainText(text);
    } finally { await runner.close(); }
  }
});
