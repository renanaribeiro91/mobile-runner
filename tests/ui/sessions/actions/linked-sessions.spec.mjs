import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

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
  return { page, stopCall: async () => { await expect.poll(() => readFile(`${fixturePath}.stop`, 'utf8').then(Boolean, () => false)).toBe(true); return JSON.parse(await readFile(`${fixturePath}.stop`, 'utf8')); },
    relinkCalls: async () => (await readFile(`${fixturePath}.relink`, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line)),
    close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

const open = (page, label) => page.getByTestId('session-card').filter({ hasText: label }).first().locator('.session-row').click();

test('as linhas da lista mostram a ligação, e parar o app pergunta, com o projeto ligado que só ele usa já marcado', async () => {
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
    const dialog = runner.page.getByRole('dialog', { name: 'Parar Portal?' });
    await expect(dialog.getByRole('checkbox', { name: 'Carrinho' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Parar 2 sessões' }).click();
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
    const dialog = runner.page.getByRole('dialog', { name: 'Parar Portal?' });
    await expect(dialog.getByRole('checkbox', { name: /Carrinho/ })).not.toBeChecked();
    await dialog.getByRole('button', { name: /^Parar Portal$/ }).click();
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

test('parar o app que tem projeto ligado e outro app usando: uma lista só, o provedor exclusivo já marcado, o app que usa desmarcado, e o botão conta as sessões', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal'), name('loja', 'Loja')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }] }),
    session(FIRST, 'portal', { links: [link], usedBy: [{ id: SECOND, repositoryId: 'loja' }] }), session(SECOND, 'loja', { links: [{ ...link, sessionId: FIRST }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    await runner.page.getByTestId('session-stop').click();
    const dialog = runner.page.getByRole('dialog', { name: 'Parar Portal?' });
    await expect(dialog).toContainText('Usado por 1 app. Ele segue rodando com o endereço publicado.');
    await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await expect(dialog.getByRole('checkbox', { name: /^Loja/ })).not.toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Carrinho' })).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Parar 2 sessões' })).toBeVisible();
    await dialog.getByRole('checkbox', { name: /^Loja/ }).check();
    await dialog.getByRole('button', { name: 'Parar 3 sessões' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: FIRST, alsoStop: [PROVIDER] });
  } finally { await runner.close(); }
});

test('parar o app que usa um projeto também usado por outro: o projeto compartilhado vem desmarcado, diz quem mais usa e, marcado, o outro passa ao publicado', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal'), name('loja', 'Loja')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }, { id: SECOND, repositoryId: 'loja' }] }),
    session(FIRST, 'portal', { links: [link] }), session(SECOND, 'loja', { links: [link] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    await runner.page.getByTestId('session-stop').click();
    const dialog = runner.page.getByRole('dialog', { name: /^Parar / });
    const shared = dialog.getByRole('checkbox', { name: /Carrinho/ });
    await expect(shared).not.toBeChecked();
    await expect(dialog).toContainText('Também usado por Loja (Navegador)');
    await expect(dialog.getByRole('button', { name: /^Parar Portal$/ })).toBeVisible();
    await shared.check();
    await expect(dialog).toContainText('Loja (Navegador) passa a usar o endereço publicado de Carrinho.');
    await dialog.getByRole('button', { name: 'Parar 2 sessões' }).click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: PROVIDER });
    expect((await runner.relinkCalls()).map(call => [call.sessionId, call.repositoryId, call.source, call.reason])).toEqual([[SECOND, 'carrinho', 'published', 'stopped-by-you']]);
  } finally { await runner.close(); }
});

test('cada projeto ligado tem uma linha com o seletor Seu código / Endereço publicado: trocar pede confirmação com o texto, cancelar não faz nada e confirmar pede a troca', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: [{ id: FIRST, repositoryId: 'portal' }] }), session(FIRST, 'portal', { links: [{ ...link, source: 'local' }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    const selector = runner.page.getByTestId('link-source').getByRole('combobox', { name: 'De onde vem Carrinho' });
    await expect(selector).toHaveValue('local');
    await expect(selector.locator('option')).toHaveText(['Seu código', 'Endereço publicado']);
    await selector.selectOption('published');
    const dialog = runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' });
    await expect(dialog).toContainText('O app vai recarregar com Carrinho publicado (cerca de 1 min, sem reinstalar no aparelho). A sessão de Carrinho continua rodando; pare-a se não for mais usar.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(runner.page.getByRole('dialog')).toHaveCount(0);
    expect(await runner.relinkCalls()).toEqual([]);
    await expect(selector).toHaveValue('local');
    await selector.selectOption('published');
    await runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' }).getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(runner.relinkCalls).toEqual([{ sessionId: FIRST, repositoryId: 'carrinho', source: 'published' }]);
    await expect(selector).toHaveValue('published');
    await selector.selectOption('local');
    await expect(runner.page.getByRole('dialog', { name: 'Voltar para o seu código?' })).toContainText('O app vai recarregar com o seu código de Carrinho');
    await runner.page.getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(async () => (await runner.relinkCalls()).map(call => call.source)).toEqual(['published', 'local']);
  } finally { await runner.close(); }
});

const manyHosts = count => {
  const ids = Array.from({ length: count }, (_, index) => `44444444-4444-4444-8444-${String(index).padStart(12, '0')}`);
  return { ids, data: { catalog: [name('carrinho', 'Carrinho'), ...ids.map((_, index) => name(`app${index}`, `App ${index + 1}`))], sessions: [
    session(PROVIDER, 'carrinho', { usedBy: ids.map((id, index) => ({ id, repositoryId: `app${index}` })) }), ...ids.map((id, index) => session(id, `app${index}`, { links: [link] }))] } };
};

for (const count of [1, 5]) {
  test(`parar o projeto usado por ${count} app(s): lista rolável com "Parar também" desmarcado, o botão acompanha a escolha e os que ficam passam ao publicado`, async () => {
    const { ids, data } = manyHosts(count);
    const runner = await start(data);
    try {
      await runner.page.setViewportSize({ width: 420, height: 700 });
      await open(runner.page, 'Usado por');
      await runner.page.getByTestId('session-stop').click();
      const dialog = runner.page.getByRole('dialog', { name: 'Parar Carrinho?' });
      await expect(dialog).toContainText(`Usado por ${count} ${count > 1 ? 'apps. Eles seguem rodando' : 'app. Ele segue rodando'} com o endereço publicado.`);
      const boxes = dialog.getByTestId('stop-hosts').getByRole('checkbox');
      await expect(boxes).toHaveCount(count);
      for (let index = 0; index < count; index++) await expect(boxes.nth(index)).not.toBeChecked();
      await expect(dialog.getByRole('button', { name: 'Parar Carrinho' })).toBeVisible();
      expect(await dialog.evaluate(node => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth && node.scrollWidth <= node.clientWidth; })).toBe(true);
      await boxes.first().check();
      await expect(dialog.getByRole('button', { name: 'Parar 2 sessões' })).toBeVisible();
      await boxes.first().uncheck();
      await dialog.getByRole('button', { name: 'Parar Carrinho' }).click();
      await expect.poll(runner.stopCall).toEqual({ sessionId: PROVIDER });
      expect((await runner.relinkCalls()).map(call => [call.sessionId, call.source, call.reason]).sort()).toEqual(ids.map(id => [id, 'published', 'stopped-by-you']).sort());
    } finally { await runner.close(); }
  });
}

test('sem app usando, parar é direto: nenhuma confirmação', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho')], sessions: [session(PROVIDER, 'carrinho')] });
  try {
    await open(runner.page, 'Carrinho');
    await runner.page.getByTestId('session-stop').click();
    await expect.poll(runner.stopCall).toEqual({ sessionId: PROVIDER });
    await expect(runner.page.getByRole('dialog')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('o projeto ligado que a pessoa parou mostra "Parado por você" ao lado do seletor, sem aviso; parado sem aviso prévio mostra o aviso com o motivo; falhou mostra o alerta com Ver o erro', async () => {
  const runner = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { state: 'STOPPED' }), session(FIRST, 'portal', { links: [{ ...link, state: 'STOPPED', source: 'published', fallbackReason: 'stopped-by-you' }] })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    await expect(runner.page.getByTestId('link-stopped-by-you')).toHaveText('Parado por você');
    await expect(runner.page.getByTestId('link-source').getByRole('combobox')).toHaveValue('published');
    await expect(runner.page.getByTestId('link-failed')).toHaveCount(0);
    await expect(runner.page.getByTestId('link-fell-stopped')).toHaveCount(0);
  } finally { await runner.close(); }
  const unasked = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { state: 'STOPPED' }), session(FIRST, 'portal', { links: [{ ...link, state: 'STOPPED', source: 'published', fallbackReason: 'stopped' }] })] });
  try {
    await open(unasked.page, 'Ligado a Carrinho');
    await expect(unasked.page.getByTestId('link-fell-stopped')).toContainText('foi parado');
    await expect(unasked.page.getByTestId('link-fell-stopped').getByRole('button', { name: 'Voltar para o seu código' })).toBeVisible();
    await expect(unasked.page.getByTestId('link-fell-stopped').getByRole('button', { name: 'Ver o erro' })).toHaveCount(0);
  } finally { await unasked.close(); }
  const failed = await start({ catalog: [name('carrinho', 'Carrinho'), name('portal', 'Portal')], sessions: [
    session(PROVIDER, 'carrinho', { state: 'FAILED' }), session(FIRST, 'portal', { links: [{ ...link, state: 'FAILED', source: 'published', fallbackReason: 'failed' }] })] });
  try {
    await open(failed.page, 'Ligado a Carrinho');
    const notice = failed.page.getByTestId('link-failed');
    await expect(notice.getByRole('button', { name: 'Ver o erro' })).toBeVisible();
    await expect(notice.getByRole('button', { name: 'Voltar para o seu código' })).toBeVisible();
  } finally { await failed.close(); }
});

test('vários projetos ligados cabem numa lista de uma linha cada, e o seletor mostra o que o núcleo usa: o que caiu no publicado aparece publicado', async () => {
  const providers = ['carrinho', 'estoque', 'cobranca'];
  const ids = ['44444444-4444-4444-8444-444444444441', '44444444-4444-4444-8444-444444444442', '44444444-4444-4444-8444-444444444443'];
  const runner = await start({ catalog: [...providers.map(id => name(id, id[0].toUpperCase() + id.slice(1))), name('portal', 'Portal')], sessions: [
    ...providers.map((id, at) => session(ids[at], id)),
    session(FIRST, 'portal', { links: providers.map((id, at) => ({ ...link, repositoryId: id, sessionId: ids[at], ...(at === 1 ? { source: 'published', fallbackReason: 'failed' } : {}) })) })] });
  try {
    await open(runner.page, 'Ligado a Carrinho');
    const rows = runner.page.getByTestId('link-source');
    await expect(rows).toHaveCount(3);
    await expect(runner.page.getByTestId('session-links')).toContainText('Projetos ligados · 2 de 3 no seu código');
    await expect(rows.getByRole('combobox')).toHaveCount(3);
    await expect(rows.nth(1).getByRole('combobox')).toHaveValue('published');
    await expect(rows.nth(0).getByRole('combobox')).toHaveValue('local');
    const heights = await rows.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().height)));
    expect(new Set(heights).size, 'uma linha de mesma altura por projeto').toBe(1);
    await expect(runner.page.getByTestId('link-failed')).toContainText('Estoque não subiu');
    await expect(runner.page.getByTestId('link-stopped-by-you')).toHaveCount(0);
    await rows.nth(0).getByRole('combobox').selectOption('published');
    await runner.page.getByRole('dialog', { name: 'Usar o endereço publicado?' }).getByRole('button', { name: 'Trocar' }).click();
    await expect.poll(async () => (await runner.relinkCalls()).map(call => [call.repositoryId, call.source])).toEqual([['carrinho', 'published']]);
    await expect(rows.nth(0).getByRole('combobox')).toHaveValue('published');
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
