import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '../..');
const output = path.join(repo, '.godmode/runs/fechamento/m3');
const require = createRequire(path.join(repo, 'package.json'));
const { _electron: electron } = require('@playwright/test');
const { createServer } = await import(require.resolve('vite').replace(/\/dist\/.*$/, '/dist/node/index.js').replace(/^/, 'file://'));

const now = new Date().toISOString();
const repository = { id: 'app', checkoutPath: '/work/loja-app', defaultBranch: 'develop', manifest: { displayName: 'loja-app', stages: { dsv: {}, prd: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [] } };
const cell = { available: true };
const contract = { schemaVersion: 3, node: '22',
  environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['config:dsv', 'start'], port: 4200 }, android: { scripts: ['build:android'], flavor: 'dsv' } }, hml: { name: 'Homologação', web: { scripts: ['start'] } }, prd: { name: 'Produção', android: { scripts: ['build:prd'] } } },
  variables: [{ name: 'API_URL' }], requires: [{ name: 'remote:carrinho', variable: 'MFE_CARRINHO_URL' }] };
const refs = { current: { name: 'feat/login', subject: 'login', committedAt: now, unpushed: false, dirty: false }, branches: [{ name: 'feat/login', subject: 'login', committedAt: now, unpushed: false }], tags: [] };
const options = { stages: { dsv: {}, prd: {} }, platforms: { web: {}, android: {}, ios: {} }, variants: [],
  contract: { names: { environments: { dsv: 'Desenvolvimento', prd: 'Produção' }, variants: {} }, availability: { '': { dsv: { web: cell, android: cell, ios: { available: false, reason: 'sem script para o iPhone.' } }, prd: { web: { available: false, reason: 'sem script para o navegador.' }, android: cell, ios: { available: false, reason: 'sem script para o iPhone.' } } } }, provides: null, requires: contract.requires } };

await mkdir(output, { recursive: true });
const server = await createServer({ configFile: path.join(repo, 'vite.config.mjs'), server: { port: 0 } });
await server.listen();
const app = await electron.launch({ args: [path.join(repo, 'tests/ui/blank-window-main.cjs')], cwd: repo });
try {
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, contract, refs, options }) => {
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      if (channel === 'catalog.list') return [repository, { id: 'carrinho', checkoutPath: '/work/carrinho-mfe', defaultBranch: 'main', manifest: { displayName: 'carrinho-mfe', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }];
      if (channel === 'git.branches') return refs;
      if (channel === 'session.options') return options;
      if (channel === 'session.linkable') return payload.repositoryId === 'app' ? [{ name: 'remote:carrinho', variable: 'MFE_CARRINHO_URL', providers: [{ repositoryId: 'carrinho', name: 'Carrinho', label: 'Carrinho', startable: true, running: { id: 'p1' } }] }] : [];
      if (channel === 'contract.read') return { repositoryId: 'app', file: '.mobile-runner.json', version: { mode: 'local', branch: 'feat/login', sha: 'a' }, folderBranch: 'feat/login', editable: true, present: true, contract, scripts: ['start', 'config:dsv', 'build:android'], detected: { node: { version: '22.12.0', source: '.mobile-runner.json' }, install: { manager: 'npm', source: 'package-lock.json' }, flavors: [], schemes: [] } };
      if (channel === 'session.plan') return { status: 'READY', planDigest: 'a'.repeat(64), commitSha: 'b'.repeat(40), items: [] };
      if (channel === 'settings.get') return {};
      if (channel === 'doctor.run') return { prerequisites: [] };
      return [];
    } };
  }, { repository, contract, refs, options });
  await page.goto(server.resolvedUrls.local[0]);
  const nav = name => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name, exact: true }).click();
  const shots = async name => {
    for (const [theme, button] of [['dark', 'Tema escuro'], ['light', 'Tema claro']]) {
      await page.getByRole('button', { name: button }).click();
      for (const [width, height] of [[1280, 800], [420, 900]]) {
        await page.setViewportSize({ width, height });
        await page.mouse.move(width - 5, height - 5);
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(output, `${name}-${theme}-${width}.png`), fullPage: width < 800 });
      }
    }
  };
  await nav('Nova sessão');
  const section = page.getByRole('region', { name: 'Nova sessão' });
  await section.getByLabel('Projeto', { exact: true }).selectOption('app');
  await page.getByRole('group', { name: 'Projetos ligados' }).waitFor();
  await shots('nova-sessao');
  await nav('Projetos');
  await page.getByRole('button', { name: /Abrir loja-app/ }).click();
  await page.getByRole('button', { name: 'Como configurar' }).last().waitFor();
  await shots('projeto-visao-geral');
} finally { await app.close(); await server.close(); }
