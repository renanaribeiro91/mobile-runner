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
  'import { appendFileSync, readFileSync, writeFileSync } from "node:fs";',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  '  let result = [];',
  '  if (channel === "catalog.list") result = data.catalog;',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "session.relink") {',
  '    appendFileSync(process.env.MR_TEST_FIXTURE + ".relink", JSON.stringify(payload) + "\\n");',
  '    for (const item of data.sessions) if (item.id === payload.sessionId) for (const each of item.links ?? []) if (each.repositoryId === payload.repositoryId) each.source = payload.source ?? "local";',
  '    writeFileSync(process.env.MR_TEST_FIXTURE, JSON.stringify(data)); result = {};',
  '  }',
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
    relinkCalls: async () => (await readFile(`${fixturePath}.relink`, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line)),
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
    const dialog = runner.page.getByRole('dialog', { name: /^Parar / });
    await expect(dialog).toContainText('Loja está usando Portal desta sessão');
    await expect(dialog.getByRole('checkbox', { name: 'Parar também Carrinho' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Só parar' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST, alsoStop: [PROVIDER] });
  } finally { await runner.close(); }
});

test('cada projeto ligado tem o seletor Seu código / Endereço publicado: trocar pede confirmação com o texto, cancelar não faz nada e confirmar pede a troca', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }] }), session(FIRST, 'portal', { links: [{ ...link, source: 'local' }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    const selector = runner.page.getByTestId('link-source');
    await expect(selector.getByRole('radio', { name: 'Seu código' })).toBeChecked();
    await selector.getByRole('radio', { name: 'Endereço publicado' }).click();
    const dialog = runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' });
    await expect(dialog).toContainText('O app vai recarregar com Carrinho publicado (cerca de 1 min, sem reinstalar no aparelho). A sessão de Carrinho continua rodando; pare-a se não for mais usar.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(runner.page.getByRole('dialog')).toHaveCount(0);
    expect(await runner.relinkCalls()).toEqual([]);
    await expect(selector.getByRole('radio', { name: 'Seu código' })).toBeChecked();
    await selector.getByRole('radio', { name: 'Endereço publicado' }).click();
    await runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' }).getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(runner.relinkCalls).toEqual([{ sessionId: FIRST, repositoryId: 'carrinho', source: 'published' }]);
    await expect(selector.getByRole('radio', { name: 'Endereço publicado' })).toBeChecked();
    await selector.getByRole('radio', { name: 'Seu código' }).click();
    await expect(runner.page.getByRole('dialog', { name: 'Voltar para o seu código?' })).toContainText('O app vai recarregar com o seu código de Carrinho');
    await runner.page.getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(async () => (await runner.relinkCalls()).map(call => call.source)).toEqual(['published', 'local']);
  } finally { await runner.close(); }
});

test('parar o projeto usado por apps oferece Parar e o apps passam ao publicado (todos listados) ou Só parar', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal'), name('loja', 'Loja')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }, { id: SECOND, repositoryId: 'loja' }] }),
    session(FIRST, 'portal', { links: [link] }), session(SECOND, 'loja', { links: [link] })] });
  try {
    await runner.page.setViewportSize({ width: 420, height: 700 });
    await open(runner.page, 'Usado por');
    await runner.page.getByTestId('session-stop').click();
    const dialog = runner.page.getByRole('dialog', { name: /^Parar / });
    await expect(dialog.getByRole('button', { name: 'Só parar' })).toBeVisible();
    await expect(dialog).toContainText('Portal e Loja estão usando Carrinho desta sessão. Escolha como eles continuam.');
    expect(await dialog.evaluate(node => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth; })).toBe(true);
    await dialog.getByRole('button', { name: 'Parar e usar Carrinho publicado' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: PROVIDER });
    expect((await runner.relinkCalls()).map(call => [call.sessionId, call.repositoryId, call.source]).sort()).toEqual([[FIRST, 'carrinho', 'published'], [SECOND, 'carrinho', 'published']]);
  } finally { await runner.close(); }
});

test('o aviso de que o projeto parou oferece Usar o endereço publicado ao lado de Iniciar de novo', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { state: 'STOPPED' }), session(FIRST, 'portal', { links: [{ ...link, state: 'STOPPED' }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    const notice = runner.page.getByTestId('link-stopped');
    await expect(notice.getByRole('button', { name: 'Iniciar de novo' })).toBeVisible();
    await notice.getByRole('button', { name: 'Usar o endereço publicado' }).click();
    await runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' }).getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(runner.relinkCalls).toEqual([{ sessionId: FIRST, repositoryId: 'carrinho', source: 'published' }]);
    await expect(runner.page.getByTestId('link-stopped')).toHaveCount(0);
  } finally { await runner.close(); }
});
