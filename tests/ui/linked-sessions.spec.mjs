import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const PROVIDER = '11111111-1111-4111-8111-111111111111';
const FIRST = '22222222-2222-4222-8222-222222222222';
const SECOND = '33333333-3333-4333-8333-333333333333';
const name = (id, displayName) => ({ id, defaultBranch: 'main', manifest: { displayName, stages: { dsv: {} }, platforms: { web: {} }, variants: [] } });

// A throwaway core: it lists the fixture and records what the window asks `session.stop` to do.
const fakeCore = [
  'import { readFileSync, writeFileSync } from "node:fs";',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  '  let result = [];',
  '  if (channel === "catalog.list") result = data.catalog;',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "session.stop") { writeFileSync(process.env.MR_TEST_FIXTURE + ".stop", JSON.stringify(payload)); result = { id: payload.sessionId, state: "STOPPING" }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

const link = { repositoryId: 'carrinho', sessionId: PROVIDER, startedHere: true, state: 'RUNNING' };
const session = (id, repositoryId, extra = {}) => ({ id, repositoryId, state: 'RUNNING', stage: 'dsv', platform: 'web', createdAt: '2026-10-31T21:00:00Z', ...extra });

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-linked-ui-')));
  const corePath = path.join(dataDir, 'fake-core.mjs');
  const fixturePath = path.join(dataDir, 'fixture.json');
  await writeFile(corePath, fakeCore);
  await writeFile(fixturePath, JSON.stringify(data));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: corePath, MR_TEST_FIXTURE: fixturePath, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
  return { page, stopCall: async () => JSON.parse(await readFile(`${fixturePath}.stop`, 'utf8')),
    close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

const open = (page, label) => page.getByTestId('session-card').filter({ hasText: label }).first().locator('.session-row').click();

test('as linhas da lista mostram a ligação, e parar o app para direto, junto só com o que ele iniciou e ninguém mais usa', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }] }), session(FIRST, 'portal', { links: [{ ...link, sourceMode: 'ref', ref: 'feat/x' }], liveReload: { state: 'ACTIVE' }, commit: { branch: 'develop', message: 'ajuste do menu' } })] });
  try {
    await expect(runner.page.getByTestId('session-relation').filter({ hasText: 'Ligado a Carrinho (feat/x)' })).toBeVisible();
    await expect(runner.page.getByTestId('session-relation').filter({ hasText: 'Usado por Portal' })).toBeVisible();
    await expect(runner.page.getByTestId('session-row-code')).toHaveText(['', 'develop']);
    await expect(runner.page.getByTestId('session-card').filter({ hasText: 'Ligado a Carrinho' }).getByTestId('session-kind')).toHaveText('Desenvolver');
    await open(runner.page, 'Ligado a Carrinho');
    await expect(runner.page.getByTestId('session-code')).toHaveText('develop');
    await expect(runner.page.getByTestId('session-code')).toHaveAttribute('title', 'develop');
    for (const width of [1440, 1280, 1100, 960, 820]) {
      await runner.page.setViewportSize({ width, height: 800 });
      const [stopBox, codeBox] = await Promise.all([runner.page.getByTestId('session-stop').boundingBox(), runner.page.getByTestId('session-code').boundingBox()]);
      expect(codeBox.y, `largura ${width}`).toBeGreaterThanOrEqual(stopBox.y + stopBox.height);
    }
    await runner.page.setViewportSize({ width: 1280, height: 800 });
    await runner.page.getByTestId('session-stop').click();
    await expect(runner.page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST, alsoStop: [PROVIDER] });
  } finally { await runner.close(); }
});

test('provedor que outro app vivo usa continua rodando quando o app para', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal'), name('loja', 'Loja')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }, { id: SECOND, repositoryId: 'loja' }] }),
    session(FIRST, 'portal', { links: [link] }), session(SECOND, 'loja', { links: [{ ...link, startedHere: false }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    await runner.page.getByTestId('session-stop').click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST });
  } finally { await runner.close(); }
});

test('provedor sem app vivo usando aparece como "Sem app usando", com Parar; o que tem consumidor não', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { unused: true }), session(FIRST, 'portal', { state: 'RUNNING' })] });
  try {
    await expect(runner.page.getByTestId('session-relation').filter({ hasText: 'Sem app usando' })).toHaveCount(1);
    await open(runner.page, 'Sem app usando');
    await expect(runner.page.getByTestId('session-unused')).toHaveText('Sem app usando. Parar');
    await runner.page.getByTestId('session-unused').getByRole('button', { name: 'Parar' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: PROVIDER });
  } finally { await runner.close(); }
});

test('sessão de Branch mostra a branch e o commit, e parar para direto', async () => {
  const runner = await start({ catalog: [name('portal', 'Portal')], sessions: [
    session(FIRST, 'portal', { platform: 'android', sourceMode: 'ref', ref: 'feat/login', appVersion: '1.4.2', appStatus: 'OPEN', liveReload: { state: 'UNAVAILABLE', code: 'LIVE_RELOAD_BRANCH_APP' }, commitSha: 'a1b2c3d4e5f6', commit: { branch: 'feat/login', message: 'novo login' } })] });
  try {
    await open(runner.page, 'Portal');
    await expect(runner.page.getByTestId('session-code')).toHaveText('feat/login · a1b2c3d');
    await expect(runner.page.getByTestId('session-version')).toHaveText('v1.4.2');
    await expect(runner.page.getByTestId('session-space').getByTestId('session-kind')).toHaveText('Testar uma branch');
    await expect(runner.page.getByTestId('session-source-note')).toHaveText(/^Instalado em .+; funciona sem o Runner\.$/);
    await runner.page.getByTestId('session-stop').click();
    await expect(runner.page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST });
  } finally { await runner.close(); }
});

test('parar só pergunta quando outro app usa a sessão: diz quem fica sem ela e oferece o que ela iniciou', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal'), name('loja', 'Loja')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }] }),
    session(FIRST, 'portal', { links: [link], usedBy: [{ id: SECOND, repositoryId: 'loja' }] }), session(SECOND, 'loja', { links: [{ ...link, sessionId: FIRST }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    await runner.page.getByTestId('session-stop').click();
    const dialog = runner.page.getByRole('dialog', { name: 'Parar esta sessão?' });
    await expect(dialog).toContainText('Loja fica sem Portal.');
    await expect(dialog.getByRole('checkbox', { name: 'Parar também Carrinho' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Parar sessão' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST, alsoStop: [PROVIDER] });
  } finally { await runner.close(); }
});
