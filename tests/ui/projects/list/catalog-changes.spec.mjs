import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = name => ({ id: name, checkoutPath: `/work/${name}`, defaultBranch: 'develop', manifest: { displayName: name, stages: { dsv: {} }, platforms: { web: {} }, variants: [] } });

async function open(initial) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repositories }) => {
    window.__repositories = repositories; window.__handlers = new Set();
    window.__emit = (event, payload = {}) => { for (const handler of window.__handlers) handler({ event, payload }); };
    window.runner = {
      on: handler => { window.__handlers.add(handler); return () => window.__handlers.delete(handler); },
      invoke: async (channel, payload) => {
        if (channel === 'catalog.list') return window.__repositories;
        if (channel === 'files.pick') return { paths: ['/work/nova'] };
        if (channel === 'projects.inspect') return { apps: [{ name: 'nova', kind: 'app', projectRoot: '.', capabilities: {} }], issues: [] };
        if (channel === 'catalog.add') { window.__repositories = [...window.__repositories, window.__make('nova')]; window.__emit('catalog.changed', { repositoryId: 'nova' }); return { id: 'nova' }; }
        if (channel === 'git.branches') return { branches: [], tags: [], current: 'develop' };
        if (channel === 'contract.read') return { repositoryId: 'nova', file: '.mobile-runner.json', version: { branch: 'develop', sha: 'abc' }, folderBranch: 'develop', editable: true, present: false, contract: null, scripts: [] };
        return [];
      },
    };
    window.__make = name => ({ id: name, checkoutPath: `/work/${name}`, defaultBranch: 'develop', manifest: { displayName: name, stages: { dsv: {} }, platforms: { web: {} }, variants: [] } });
  }, { repositories: initial.map(repository) });
  await page.goto(server.resolvedUrls.local[0]);
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  return { app, server, page, go: name => nav.getByRole('button', { name, exact: true }).click() };
}
const changeCatalog = (page, update) => page.evaluate(names => { window.__repositories = names.map(window.__make); window.__emit('catalog.changed'); }, update);

test('projeto adicionado ou removido fora da tela (agente, outra janela) aparece e some na lista na hora', async () => {
  const { app, server, page, go } = await open([]);
  try {
    await go('Projetos');
    await expect(page.getByRole('heading', { name: 'Nenhum projeto ainda' })).toBeVisible();
    await changeCatalog(page, ['alfa']);
    await expect(page.getByRole('button', { name: 'Abrir alfa' })).toBeVisible();
    await changeCatalog(page, ['alfa', 'beta']);
    await changeCatalog(page, ['alfa', 'beta', 'gama']);
    await expect(page.getByRole('button', { name: 'Abrir beta' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Abrir gama' })).toBeVisible();
    await changeCatalog(page, ['beta', 'gama']);
    await expect(page.getByRole('button', { name: 'Abrir alfa' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Abrir beta' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('com a tela de projetos aberta em segundo plano, a mudança já está lá ao voltar', async () => {
  const { app, server, page, go } = await open(['alfa']);
  try {
    await go('Projetos');
    await expect(page.getByRole('button', { name: 'Abrir alfa' })).toBeVisible();
    await go('Nova sessão');
    await changeCatalog(page, ['alfa', 'beta']);
    await expect(page.getByRole('region', { name: 'Nova sessão' }).getByRole('combobox', { name: 'Projeto' }).locator('option')).toHaveText(['Selecione um projeto', 'alfa', 'beta']);
    await go('Projetos');
    await expect(page.getByRole('button', { name: 'Abrir beta' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('adicionar já abre o projeto e a lista, ao voltar, o traz', async () => {
  const { app, server, page, go } = await open(['alfa']);
  try {
    await go('Projetos');
    await page.getByRole('button', { name: 'Adicionar projeto' }).click();
    await expect(page.getByRole('heading', { name: 'nova' })).toBeVisible();
    await page.getByRole('button', { name: 'Todos os projetos' }).click();
    await expect(page.getByRole('button', { name: 'Abrir nova' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});
