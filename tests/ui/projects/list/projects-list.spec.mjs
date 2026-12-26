import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = name => ({ id: name, checkoutPath: `/work/${name}`, defaultBranch: 'develop', manifest: { displayName: name, stages: { dsv: {} }, platforms: { web: {} }, variants: [] } });

async function open() {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repositories }) => {
    window.__calls = []; window.__repositories = repositories;
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      window.__calls.push({ channel, payload });
      if (channel === 'catalog.list') return window.__repositories;
      if (channel === 'catalog.remove') { window.__repositories = window.__repositories.filter(item => item.id !== payload.id); return { removed: true }; }
      return [];
    } };
  }, { repositories: [repository('alfa'), repository('beta')] });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
  return { app, server, page, calls: name => page.evaluate(channel => window.__calls.filter(call => call.channel === channel).map(call => call.payload), name) };
}

test('a lista tem um único Adicionar projeto e cada linha tem Remover, com confirmação', async () => {
  const { app, server, page, calls } = await open();
  try {
    await expect(page.getByRole('button', { name: /Adicionar projeto/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Escolher pasta|Cadastrar projeto/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Remover beta' }).click();
    await expect(page.getByRole('dialog', { name: 'Remover este projeto?' })).toContainText('beta sai da lista do Runner');
    await page.getByRole('dialog').getByRole('button', { name: 'Remover projeto' }).click();
    await expect.poll(async () => (await calls('catalog.remove')).at(-1)).toEqual({ id: 'beta' });
    await expect(page.getByRole('button', { name: 'Abrir beta' })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('a lista de projetos e as sessões em execução se atualizam ao voltar para a janela', async () => {
  const { app, server, page } = await open();
  try {
    await expect(page.getByRole('button', { name: 'Abrir gama' })).toHaveCount(0);
    await page.evaluate(repositoryOf => { window.__repositories = [...window.__repositories, repositoryOf]; window.dispatchEvent(new Event('focus')); }, repository('gama'));
    await expect(page.getByRole('button', { name: 'Abrir gama' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});
