import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const WEB = '55555555-5555-4555-8555-555555555555';
const SIDE = 128;
function png() {
  const rows = Buffer.alloc((SIDE * 3 + 1) * SIDE, 90);
  for (let y = 0; y < SIDE; y++) rows[y * (SIDE * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(SIDE, 0); header.writeUInt32BE(SIDE, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

// A throwaway core: it reads the fixture on every call, so a test changes what the window finds (logs, the session) while it runs.
const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let timer;',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, action: payload?.action, steps: payload?.steps }) + "\\n");',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "session.list") result = fixture().sessions;',
  '  else if (channel === "logs.query") result = fixture().logs.map(log => ({ ...log, sessionId: payload.sessionId }));',
  '  else if (channel === "recording.save") result = { file: "/tmp/gravacao.webm" };',
  '  else if (channel === "session.capture") result = { file: "/tmp/captura.png" };',
  '  else if (channel === "session.record") result = payload.action === "stop" ? { file: "/tmp/gravacao.webm" } : {};',
  '  else if (channel === "session.page") result = { url: "http://127.0.0.1:4200/", webview: true, canGoBack: false, canGoForward: false };',
  '  else if (channel === "device.stream" && payload.action === "start") {',
  '    process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "meta", width: 128, height: 128, interactive: fixture().interactive !== false } });',
  '    timer = setInterval(() => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "image", data: Buffer.from(fixture().png, "base64") } }), 100);',
  '  } else if (channel === "device.stream") clearInterval(timer);',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
  'setInterval(() => { const data = fixture(); for (const session of data.sessions) process.parentPort.postMessage({ event: "logs.appended", payload: { sessionId: session.id } }); }, 250);',
].join('\n');

const at = (minute, second) => `2026-10-31T21:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`;
const log = (channel, severity, message, second) => ({ ts: at(0, second), channel, severity, message });
const logs = [
  log('runner', 'info', 'Sessão iniciada.', 1), log('runner', 'info', 'Servidor pronto.', 2),
  log('console', 'error', 'Falha ao ler o carrinho.', 3), log('console', 'error', 'Falha ao ler o estoque.', 4), log('console', 'error', 'Falha ao ler o perfil.', 5), log('console', 'warn', 'Imagem grande.', 6),
  ...[7, 8, 9, 10].map(second => log('http', 'info', `GET 200 /api/item/${second} · 12 ms`, second)),
  ...[11, 12].map(second => log('http', 'error', `GET 500 /api/falha/${second} · 30 ms`, second)),
];
const android = { id: ANDROID, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'android', createdAt: new Date().toISOString(), device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' };
const web = { id: WEB, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' };

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-organization-')));
  const calls = path.join(dataDir, 'calls.log');
  await writeFile(calls, '');
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json');
  const fixture = { png: png(), logs, ...data };
  await writeFile(fixtureFile, JSON.stringify(fixture));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'),
    MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const seen = channel => readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel);
  const change = patch => writeFileSync(fixtureFile, JSON.stringify({ ...fixture, ...patch }));
  return { page, seen, change, errors, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('Logs: Origem e Nível são dois grupos com rótulo, as contagens de um respeitam o outro e o resumo diz o que está na tela', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    const origin = page.getByRole('group', { name: 'Origem' }), level = page.getByRole('group', { name: 'Nível' });
    const summary = page.getByTestId('log-summary');
    await expect(summary).toContainText('Logs — 12 linhas');
    await expect(origin.getByRole('button', { name: /^Rede/ })).toContainText('6');
    await origin.getByRole('button', { name: /^Rede/ }).click();
    await expect(summary).toContainText('Logs · Rede — 6 linhas');
    await expect(level.getByRole('button', { name: /^Erros/ })).toContainText('2');
    await expect(level.getByRole('button', { name: /^Info/ })).toContainText('4');
    await level.getByRole('button', { name: /^Erros/ }).click();
    await expect(summary).toContainText('Logs · Rede · Erros — 2 linhas');
    await expect(origin.getByRole('button', { name: /^App/ })).toContainText('3');
    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(summary).toContainText('Logs — 12 linhas');
    await level.getByRole('button', { name: /^Erros/ }).click();
    await expect(origin.getByRole('button', { name: /^App/ })).toContainText('3');
    await expect(origin.getByRole('button', { name: /^Rede/ })).toContainText('2');
    await expect(summary).toContainText('Logs · Erros — 5 linhas');
  } finally { await runner.close(); }
});

test('Logs: com filtros ativos e o app recarregando (a leitura volta vazia), os filtros e o resumo continuam; quando as linhas voltam, a lista volta', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    const origin = page.getByRole('group', { name: 'Origem' }), summary = page.getByTestId('log-summary');
    await origin.getByRole('button', { name: /^Rede/ }).click();
    await page.getByRole('group', { name: 'Nível' }).getByRole('button', { name: /^Erros/ }).click();
    await expect(summary).toContainText('Logs · Rede · Erros — 2 linhas');
    runner.change({ logs: [] });
    await expect(summary).toContainText('— 0 linhas');
    await expect(origin).toBeVisible();
    await expect(page.getByRole('group', { name: 'Nível' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Limpar filtros' })).toBeVisible();
    await expect(page.getByTestId('log-head')).toBeVisible();
    runner.change({ logs });
    await expect(summary).toContainText('Logs · Rede · Erros — 2 linhas');
    await expect(page.getByTestId('log-view')).toContainText('/api/falha/11');
  } finally { await runner.close(); }
});

test('Aparelho: Capturar e Gravar são ícones com dica na barra de baixo, separados das teclas, e valem também sem toque', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    const bar = page.getByRole('toolbar', { name: 'Ações do aparelho' });
    const keys = bar.getByRole('group', { name: 'Teclas do aparelho' }), media = bar.getByRole('group', { name: 'Capturar e gravar' });
    await expect(keys.getByRole('button')).toHaveCount(3);
    await expect(media.getByRole('button')).toHaveCount(3);
    await expect(page.locator('.device-head').getByRole('button')).toHaveCount(0);
    expect(await media.evaluate(node => getComputedStyle(node).borderLeftWidth)).toBe('1px');
    await media.getByRole('button', { name: 'Gravar a tela' }).hover();
    await expect(page.getByRole('tooltip')).toHaveText('Gravar a tela');
  } finally { await runner.close(); }
  const viewOnly = await start({ interactive: false, sessions: [android] });
  try {
    const bar = viewOnly.page.getByRole('toolbar', { name: 'Ações do aparelho' });
    await expect(bar.getByRole('group', { name: 'Capturar e gravar' }).getByRole('button', { name: 'Gravar a tela' })).toBeEnabled();
    await expect(bar.getByRole('group', { name: 'Teclas do aparelho' })).toHaveCount(0);
  } finally { await viewOnly.close(); }
});

test('Aparelho: clique duplo em Gravar começa uma gravação só; trocar de aba não a interrompe; parar (inclusive com duplo clique) salva uma vez, sem erro', async () => {
  test.setTimeout(120000);
  const runner = await start({ sessions: [android] });
  const { page } = runner;
  try {
    const media = page.getByRole('group', { name: 'Capturar e gravar' });
    await media.getByRole('button', { name: 'Gravar a tela' }).dblclick();
    const stop = media.getByRole('button', { name: /^Parar gravação, \d+:\d{2}$/ });
    await expect(stop).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('status').filter({ hasText: /^Gravando \d+:\d{2}$/ })).toBeVisible();
    expect(runner.seen('recording.check')).toHaveLength(1);
    await page.getByRole('tab', { name: 'Desempenho' }).click();
    await page.getByRole('tab', { name: 'Logs' }).click();
    await expect(stop).toBeVisible();
    await stop.dblclick();
    await expect(media.getByRole('button', { name: 'Gravar a tela' })).toBeVisible();
    await expect.poll(() => runner.seen('recording.save').length, { timeout: 15000 }).toBe(1);
    await page.waitForTimeout(500);
    expect(runner.seen('recording.save')).toHaveLength(1);
    expect(runner.seen('recording.check')[0].steps).toBe(true);
    const steps = media.getByRole('button', { name: 'Salvar passo a passo com o vídeo' });
    await steps.click();
    await expect(steps).toHaveAttribute('aria-pressed', 'false');
    await media.getByRole('button', { name: 'Gravar a tela' }).click();
    await expect(steps).toBeDisabled();
    expect(runner.seen('recording.check')[1].steps).toBe(false);
    await stop.click();
    await expect(steps).toBeEnabled();
    await steps.click();
    await expect(steps).toHaveAttribute('aria-pressed', 'true');
    expect(runner.errors).toEqual([]);
  } finally { await runner.close(); }
});

test('Navegador: Capturar e Gravar são ícones com dica na barra do app; o clique duplo em Gravar não grava duas vezes', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [web] });
  const { page } = runner;
  try {
    const bar = page.getByTestId('navigation-bar');
    const media = bar.getByRole('group', { name: 'Capturar e gravar' });
    await expect(media.getByRole('button')).toHaveCount(3);
    await media.getByRole('button', { name: 'Capturar a tela' }).click();
    await expect(page.getByTestId('saved-notice')).toContainText('Salvo em /tmp');
    await media.getByRole('button', { name: 'Gravar a tela' }).dblclick();
    await expect(media.getByRole('button', { name: /^Parar gravação, \d+:\d{2}$/ })).toHaveAttribute('aria-pressed', 'true');
    expect(runner.seen('session.record').filter(call => call.action === 'start')).toHaveLength(1);
    await media.getByRole('button', { name: /^Parar gravação/ }).click();
    await expect(media.getByRole('button', { name: 'Gravar a tela' })).toBeVisible();
    await expect.poll(() => runner.seen('session.record').filter(call => call.action === 'stop').length).toBe(1);
  } finally { await runner.close(); }
});
