import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {}, android: {} }, variants: [] } };
const iso = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const refs = {
  current: { name: 'feat/login', subject: 'ajusta o login', committedAt: iso(120), unpushed: true, dirty: false },
  branches: [
    { name: 'feat/login', subject: 'ajusta o login', committedAt: iso(120), unpushed: true },
    { name: 'develop', subject: 'junta a release', committedAt: iso(60 * 24 * 3), unpushed: false },
  ],
  tags: [{ name: 'v1.2.0', subject: 'versão 1.2.0', committedAt: iso(60 * 24 * 40) }],
};
const commit = { sha: 'abc1234'.padEnd(40, 'f'), subject: 'corrige o menu', author: 'Ana', committedAt: iso(30) };

async function open(url, shown = refs, plan = {}) {
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, refs, commit, resolved }) => {
    window.__calls = [];
    window.runner = {
      on: () => () => {},
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'git.branches') return payload.resolve ? { resolved: resolved.override ?? refs.branches.find(branch => branch.name === payload.resolve) ?? refs.tags.find(tag => tag.name === payload.resolve) } : payload.find ? { commit: payload.find.startsWith('abc1234') ? commit : null } : refs;
        if (channel === 'session.plan') return { status: 'BLOCKED', planDigest: null, items: [] };
        return [];
      },
    };
  }, { repository, refs: shown, commit, resolved: plan });
  await page.goto(url);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  return { app, page, section: page.getByRole('region', { name: 'Nova sessão' }) };
}

test('Testar uma branch: branch atual escolhida, busca, SHA colado e a linha da última alteração', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0]);
    app = opened.app;
    const { page, section } = opened;
    await expect(section.getByLabel('Projeto', { exact: true })).toHaveValue('app');
    await expect(section.getByRole('radio', { name: 'Desenvolver' })).toBeChecked();
    await expect(section.getByRole('combobox', { name: 'Branch ou tag' })).toHaveCount(0);
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    const version = section.getByRole('combobox', { name: 'Branch ou tag' });
    await expect(version).toHaveValue('feat/login');
    await expect(section.getByText('Última alteração: “ajusta o login” · há 2 h · ainda não enviada')).toBeVisible();
    await expect(section.getByText('HEAD')).toHaveCount(0);
    expect(await page.evaluate(() => window.__calls.filter(call => call.channel === 'git.branches' && !call.payload.resolve).length)).toBe(1);

    await version.click();
    const list = page.getByRole('listbox', { name: 'Versões' });
    await expect(list.getByRole('option')).toHaveText([/^feat\/login.*ajusta o login · há 2 h$/, /^develop.*junta a release · há 3 d$/, /^v1\.2\.0.*versão 1\.2\.0 · em /]);
    await version.fill('dev');
    await expect(list.getByRole('option')).toHaveText([/^develop/]);
    await list.getByRole('option', { name: 'develop' }).click();
    await expect(version).toHaveValue('develop');
    await expect(section.getByText('Última alteração: “junta a release” · há 3 d')).toBeVisible();

    await version.fill('abc1234');
    await expect(list.getByRole('option', { name: /abc1234.*corrige o menu · Ana/ })).toBeVisible();
    await list.getByRole('option').click();
    await expect(version).toHaveValue(commit.sha);
    await version.fill('deadbee');
    await expect(list.getByText('Nenhum commit com esse código')).toBeVisible();
    await page.keyboard.press('Escape');

    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await expect(section.getByRole('combobox', { name: 'Branch ou tag' })).toHaveCount(0);
    await expect(section.getByTestId('summary-text')).toContainText('cada alteração salva aparece na hora');
    await expect(section.getByText('feat/login · última alteração “ajusta o login” · há 2 h · ainda não enviada')).toBeVisible();

    await section.locator('.start-bar button').click();
    const plan = await page.evaluate(() => window.__calls.filter(call => call.channel === 'session.plan').at(-1).payload);
    expect(plan).toMatchObject({ sourceMode: 'local', platform: 'web' });
    expect(plan.ref).toBeUndefined();
  } finally { await app?.close(); await server.close(); }
});

test('uma branch enviada depois da última busca pode ser usada pelo nome digitado', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0]);
    app = opened.app;
    const { page, section } = opened;
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    const version = section.getByRole('combobox', { name: 'Branch ou tag' });
    await version.click();
    await version.fill('feat/nova-tela');
    const list = page.getByRole('listbox', { name: 'Versões' });
    await expect(list.getByRole('option')).toHaveText(['Usar a branch feat/nova-tela']);
    await list.getByRole('option').click();
    await expect(version).toHaveValue('feat/nova-tela');
    await section.locator('.start-bar button').click();
    const plan = await page.evaluate(() => window.__calls.filter(call => call.channel === 'session.plan').at(-1).payload);
    expect(plan).toMatchObject({ sourceMode: 'ref', ref: 'feat/nova-tela' });
  } finally { await app?.close(); await server.close(); }
});

test('lembra o que a pessoa quer fazer em cada projeto', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const first = await open(server.resolvedUrls.local[0]);
    app = first.app;
    await expect(first.section.getByRole('radio', { name: 'Desenvolver' })).toBeChecked();
    await first.section.getByRole('radio', { name: 'Testar uma branch' }).check();
    expect(JSON.parse(await first.page.evaluate(() => localStorage.getItem('runner.newSession')))).toMatchObject({ projects: { app: { objective: 'branch' } } });
    await first.page.reload();
    await first.page.getByRole('button', { name: 'Nova sessão' }).click();
    await expect(first.section.getByRole('radio', { name: 'Testar uma branch' })).toBeChecked();
  } finally { await app?.close(); await server.close(); }
});

test('lembra a última plataforma do projeto', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const first = await open(server.resolvedUrls.local[0]);
    app = first.app;
    await expect(first.section.getByRole('radio', { name: 'Navegador' })).toBeChecked();
    await first.section.getByRole('radio', { name: 'Android' }).check();
    const stored = await first.page.evaluate(() => localStorage.getItem('runner.newSession'));
    expect(JSON.parse(stored)).toMatchObject({ project: 'app', projects: { app: { platform: 'android' } } });
    await first.page.reload();
    await first.page.getByRole('button', { name: 'Nova sessão' }).click();
    await expect(first.section.getByRole('radio', { name: 'Android' })).toBeChecked();
  } finally { await app?.close(); await server.close(); }
});

test('Live Reload: alterações sem commit não dizem que a última alteração não foi enviada', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0], { ...refs, current: { ...refs.current, unpushed: false, dirty: true } });
    app = opened.app;
    await expect(opened.section.getByText('feat/login · última alteração “ajusta o login” · há 2 h', { exact: true })).toBeVisible();
  } finally { await app?.close(); await server.close(); }
});

test('Live Reload conta as alterações sem commit; Branch mostra o commit que o plano resolveu, não o das referências locais', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0], { ...refs, changes: 3, current: { ...refs.current, unpushed: false, dirty: true } }, { override: { subject: 'veio do remoto', committedAt: iso(10), unpushed: false } });
    app = opened.app;
    await expect(opened.section.getByText('feat/login · última alteração “ajusta o login” · há 2 h · 3 alterações sem commit', { exact: true })).toBeVisible();
    await opened.section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await expect(opened.section.getByText('Última alteração: “veio do remoto” · há 10 min', { exact: true })).toBeVisible();
    await expect(opened.section.getByText('ajusta o login')).toHaveCount(0);
  } finally { await app?.close(); await server.close(); }
});

test('Resumo: a tag de tipo fica alinhada com os outros campos, cada rótulo em cima do seu valor', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  let app;
  try {
    const opened = await open(server.resolvedUrls.local[0]);
    app = opened.app;
    const { page, section } = opened;
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    const summary = page.getByRole('complementary', { name: 'Resumo' });
    await expect(summary.locator('.session-fact').filter({ hasText: 'Tipo' }).locator('dd')).toHaveText('Testar uma branch');
    await expect(summary.locator('.session-fact .badge')).toHaveCount(0);
    const boxes = await summary.locator('.session-fact').evaluateAll(nodes => nodes.map(node => {
      const [dt, dd] = [node.querySelector('dt'), node.querySelector('dd')].map(item => item.getBoundingClientRect());
      const value = node.querySelector('dd > span:last-child').getBoundingClientRect();
      return { label: node.querySelector('dt').textContent, dtTop: Math.round(dt.top), ddTop: Math.round(dd.top), height: Math.round(dd.height), center: Math.round(value.top + value.height / 2), left: Math.round(value.left - dt.left), overflow: node.scrollWidth > node.clientWidth };
    }));
    for (const box of boxes) expect(box.overflow, box.label).toBe(false);
    for (const row of new Set(boxes.map(box => box.dtTop))) {
      const same = boxes.filter(box => box.dtTop === row);
      expect(new Set(same.map(box => box.center)).size, JSON.stringify(same)).toBe(1);
    }
    for (const box of boxes.filter(item => !['Plataforma', 'Aparelho'].includes(item.label))) {
      expect(box.left, box.label).toBe(0);
    }
  } finally { await app?.close(); await server.close(); }
});
