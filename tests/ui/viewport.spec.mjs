import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const WEB = '44444444-4444-4444-8444-444444444444';
const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "logs.query") result = [];',
  '  else if (channel === "device.viewport") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n"); result = { ok: true }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function start() {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-viewport-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json'), calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(fixtureFile, JSON.stringify({ sessions: [{ id: WEB, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const received = async () => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { page, received, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('barra de tamanho: aparelho do catálogo, girar, zoom, aparelho próprio e a escolha volta por projeto', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    const bar = page.getByTestId('viewport-bar');
    await expect(bar).toBeVisible();
    await bar.getByLabel('Aparelho').selectOption('iphone-17');
    await expect.poll(async () => (await runner.received()).at(-1)?.payload).toEqual({ sessionId: WEB, window: 'restore', params: { preset: 'iphone-17', width: 402, height: 874, fit: true } });
    await expect(bar.getByText('DPR 3')).toBeVisible();
    await bar.getByRole('button', { name: 'Girar' }).click();
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.params).toMatchObject({ preset: 'iphone-17', width: 874, height: 402 });
    await bar.getByLabel('Zoom').selectOption('0.5');
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.params).toMatchObject({ scale: 0.5 });
    await bar.getByLabel('Largura').fill('700');
    await bar.getByLabel('Largura').press('Enter');
    await expect(bar.getByLabel('Aparelho')).toHaveValue('responsive');
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.params).toMatchObject({ width: 700, height: 402, scale: 0.5 });
    await bar.getByRole('button', { name: 'Salvar aparelho' }).click();
    await bar.getByLabel('Nome do aparelho').fill('Tela da loja');
    await bar.getByLabel('Nome do aparelho').press('Enter');
    await expect(bar.getByLabel('Aparelho').locator('optgroup[label="Meus aparelhos"] option')).toHaveText('Tela da loja');
    await page.reload();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await page.getByRole('tab', { name: 'Aparelho e rede', exact: true }).click();
    await expect(page.getByTestId('viewport-bar').getByLabel('Aparelho')).toHaveValue(/custom-/);
    await expect(page.getByTestId('viewport-bar').getByRole('button', { name: 'Aplicar' })).toBeVisible();
    await page.getByTestId('viewport-bar').getByRole('button', { name: 'Remover' }).click();
    await page.getByTestId('viewport-bar').getByLabel('Aparelho').selectOption('free');
    await expect.poll(async () => (await runner.received()).at(-1)?.payload).toEqual({ sessionId: WEB, reset: true, window: 'maximize' });
  } finally { await runner.close(); }
});
