import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const SESSION = '44444444-4444-4444-8444-444444444444';

// The window's own channels are real; the core around it keeps one history like a WebView and tells the window when the page moved (session.page), as the collector does.
const fakeCore = [
  'import { readFileSync, appendFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let history = [data.start], at = 0; const native = process.env.MR_TEST_PLATFORM !== "web" && process.env.MR_TEST_NOWEBVIEW === "1";',
  'const moved = () => process.parentPort.postMessage({ event: "session.page", payload: { sessionId: data.sessions[0].id } });',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = []; else if (channel === "settings.get") result = {}; else if (channel === "session.list") result = data.sessions; else if (channel === "logs.query") result = [];',
  '  else if (channel === "session.page") result = process.env.MR_TEST_NOTE ? { url: null, webview: true, canGoBack: false, canGoForward: false, note: "Não foi possível ler o histórico da página agora." } : native ? { url: null, webview: false, canGoBack: true, canGoForward: false } : { url: history[at], webview: true, canGoBack: at > 0, canGoForward: at < history.length - 1 };',
  '  else if (channel === "session.navigate") {',
  '    appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify(payload) + "\\n");',
  '    if (payload.action === "go") { if (!/^https?:/.test(payload.url) && process.env.MR_TEST_PLATFORM === "web") { process.parentPort.postMessage({ id, ok: false, error: { code: "ARGUMENT_INVALID", reason: "Na web o endereço começa com http:// ou https://." } }); return; } history = history.slice(0, at + 1).concat(payload.url); at += 1; }',
  '    else if (payload.action === "back") at -= 1; else if (payload.action === "forward") at += 1;',
  '    setTimeout(moved, 20);',
  '  }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function open({ platform = 'web', noWebview = false, note = false } = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-nav-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const calls = path.join(dataDir, 'calls.jsonl'); await writeFile(calls, '');
  const fixture = path.join(dataDir, 'fixture.json');
  await writeFile(fixture, JSON.stringify({ start: 'http://127.0.0.1:4200/', sessions: [{ id: SESSION, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform, createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', ...(platform === 'web' ? {} : { screen: 'interactive', emulator: true }) }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, MR_TEST_PLATFORM: platform, MR_TEST_NOWEBVIEW: noWebview ? '1' : '0', MR_TEST_CALLS: calls, MR_TEST_NOTE: note ? '1' : '', VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const bar = page.getByTestId('navigation-bar');
  await expect(bar).toBeVisible();
  const sent = async count => { await expect.poll(async () => (await readFile(calls, 'utf8')).trim().split('\n').filter(Boolean).length).toBe(count); return (await readFile(calls, 'utf8')).trim().split('\n').map(line => JSON.parse(line)); };
  return { page, bar, sent, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('barra do app (navegador): mostra o endereço, Enter em http navega, Voltar e Avançar seguem o histórico e o endereço acompanha o app sem leitura repetida', async () => {
  const { bar, sent, close } = await open();
  try {
    const url = bar.getByLabel('Endereço do app');
    await expect(url).toHaveValue('http://127.0.0.1:4200/');
    await expect(bar.getByRole('button', { name: 'Voltar' })).toBeDisabled();
    await expect(bar.getByRole('button', { name: 'Voltar' })).toHaveAttribute('title', 'Não há página anterior.');
    await url.fill('https://exemplo.com/oferta'); await url.press('Enter');
    await expect(url).toHaveValue('https://exemplo.com/oferta');
    await expect(bar.getByRole('button', { name: 'Voltar' })).toBeEnabled();
    await bar.getByRole('button', { name: 'Voltar' }).click();
    await expect(url).toHaveValue('http://127.0.0.1:4200/');
    await expect(bar.getByRole('button', { name: 'Avançar' })).toBeEnabled();
    await bar.getByRole('button', { name: 'Avançar' }).click();
    await expect(url).toHaveValue('https://exemplo.com/oferta');
    await bar.getByRole('button', { name: 'Recarregar' }).click();
    expect((await sent(4)).map(item => item.action)).toEqual(['go', 'back', 'forward', 'reload']);
  } finally { await close(); }
});

test('barra do app (navegador): um endereço que não é http(s) é recusado com o motivo, sem navegar', async () => {
  const { bar, sent, close } = await open();
  try {
    await bar.getByLabel('Endereço do app').fill('meuapp://perfil'); await bar.getByLabel('Endereço do app').press('Enter');
    await expect(bar.getByRole('alert')).toContainText('começa com http://');
    await sent(1);
  } finally { await close(); }
});

test('barra do app (Android e iPhone, sem WebView): só Voltar vale; o resto fica desabilitado e diz por quê', async () => {
  const { bar, close } = await open({ platform: 'android', noWebview: true });
  try {
    await expect(bar.getByRole('button', { name: 'Voltar' })).toBeEnabled();
    await expect(bar.getByRole('button', { name: 'Avançar' })).toBeDisabled();
    await expect(bar.getByRole('button', { name: 'Avançar' })).toHaveAttribute('title', /só Voltar vale/);
    await expect(bar.getByRole('button', { name: 'Recarregar' })).toBeDisabled();
    await expect(bar.getByRole('button', { name: 'Recarregar' })).toHaveAttribute('title', /não há o que recarregar/);
  } finally { await close(); }
});

test('barra do app: quando a leitura do histórico falha, Voltar fica desabilitado e o title diz o motivo', async () => {
  const { bar, close } = await open({ platform: 'android', noWebview: true, note: true });
  try {
    await expect(bar.getByRole('button', { name: 'Voltar' })).toBeDisabled();
    await expect(bar.getByRole('button', { name: 'Voltar' })).toHaveAttribute('title', 'Não foi possível ler o histórico da página agora.');
  } finally { await close(); }
});
