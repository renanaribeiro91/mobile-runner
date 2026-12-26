import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 8000 });

const found = { apps: [
  { name: 'loja', kind: 'app', projectRoot: 'apps/loja', capabilities: { web: 'STRUCTURE_VERIFIED' } },
  { name: 'admin', kind: 'app', projectRoot: 'apps/admin', capabilities: { web: 'STRUCTURE_VERIFIED' } },
], issues: [] };

test('Adicionar projeto: pasta que falha oferece Escolher outra pasta; pasta com vários apps pede qual app e só então adiciona', async () => {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  try {
    const page = await app.firstWindow();
    await page.addInitScript(found => {
      window.__calls = []; window.__picks = ['/work/quebrada', '/work/monorepo'];
      window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'files.pick') return { paths: [window.__picks.shift()] };
        if (channel === 'projects.inspect') { if (payload.path === '/work/quebrada') throw new Error(JSON.stringify({ code: 'PROJECT_NOT_FOUND' })); return found; }
        if (channel === 'catalog.add') return { id: 'loja' };
        if (channel === 'catalog.list') return window.__calls.some(call => call.channel === 'catalog.add') ? [{ id: 'loja', checkoutPath: '/work/monorepo', defaultBranch: 'main', manifest: { displayName: 'loja', stages: {}, platforms: { web: {} }, variants: [] } }] : [];
        if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
        return [];
      } };
    }, found);
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Adicionar projeto' }).first().click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: 'Escolher outra pasta' }).click();
    const choice = page.getByRole('group', { name: 'Apps encontrados' });
    await expect(choice).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adicionar', exact: true })).toBeDisabled();
    await choice.getByRole('radio', { name: /admin/ }).check();
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'catalog.add').map(call => call.payload))).toEqual([{ path: '/work/monorepo', app: 'admin' }]);
  } finally { await app.close(); await server.close(); }
});

async function stubbed(failures) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ found, failures }) => {
    window.__calls = []; window.__picks = ['/work/loja/apps/loja', '/work/vazia', '/work/bun', '/work/monorepo'];
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      window.__calls.push({ channel, payload });
      const fail = body => { throw new Error(JSON.stringify({ prerequisites: [], ...body })); };
      if (channel === 'files.pick') return { paths: [window.__picks.shift()] };
      if (channel === 'projects.inspect') { if (failures[payload.path]) fail(failures[payload.path]); return payload.path === '/work/monorepo' ? found : { apps: [found.apps[0]], issues: [] }; }
      if (channel === 'catalog.add') { if (payload.path === '/work/bun') fail({ code: 'PACKAGE_LAYOUT_UNSUPPORTED', reason: 'O arquivo bun.lockb não é aceito.' }); return { id: 'loja' }; }
      if (channel === 'catalog.list') return window.__calls.some(call => call.channel === 'catalog.add' && call.payload.app) ? [{ id: 'loja', checkoutPath: '/work/monorepo', defaultBranch: 'main', manifest: { displayName: 'loja', stages: {}, platforms: { web: {} }, variants: [] } }] : [];
      if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
      return [];
    } };
  }, { found, failures });
  await page.goto(server.resolvedUrls.local[0]);
  return { app, server, page };
}

test('Adicionar projeto: pasta sem commit ou dentro de outra diz o que fazer, e o motivo do formato de dependências aparece', async () => {
  const { app, server, page } = await stubbed({ '/work/loja/apps/loja': { code: 'GIT_REFERENCE_UNAVAILABLE' }, '/work/vazia': { code: 'GIT_REFERENCE_UNAVAILABLE' } });
  try {
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Adicionar projeto' }).first().click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('Escolha a pasta raiz de um projeto Git (a que tem a pasta .git) com ao menos um commit.');
    await expect(alert).not.toContainText('atualizar as versões');
    await alert.getByRole('button', { name: 'Escolher outra pasta' }).click();
    await expect(alert).toContainText('com ao menos um commit');
    await alert.getByRole('button', { name: 'Escolher outra pasta' }).click();
    await expect(alert).toContainText('O arquivo bun.lockb não é aceito.');
  } finally { await app.close(); await server.close(); }
});

test('Nova sessão sem projeto cadastrado usa o mesmo Adicionar projeto: pasta com vários apps pergunta qual', async () => {
  const { app, server, page } = await stubbed({});
  try {
    await page.evaluate(() => { window.__picks = ['/work/monorepo']; });
    await page.getByRole('button', { name: 'Nova sessão' }).click();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByRole('button', { name: 'Adicionar projeto' }).click();
    const choice = section.getByRole('group', { name: 'Apps encontrados' });
    await expect(choice).toBeVisible();
    await choice.getByRole('radio', { name: /admin/ }).check();
    await section.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__calls.filter(call => call.channel === 'catalog.add').map(call => call.payload))).toEqual([{ path: '/work/monorepo', app: 'admin' }]);
  } finally { await app.close(); await server.close(); }
});
