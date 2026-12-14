import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from './renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', checkoutPath: '/work/app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } };
const what = {
  node: 'A versão do Node que o projeto pede para instalar e rodar.',
  registry: 'O Runner baixa as dependências do projeto do registro npm configurado (registry.example.invalid).',
  disk: 'O espaço livre que o Runner usa para dependências e builds.',
  workspace: 'As dependências do commit escolhido, que o Runner baixa antes de rodar o app.',
  branch: 'A versão do código do projeto que o Runner vai rodar.',
};
const offline = { items: [
  { id: 'branch', status: 'ok', quiet: true, message: 'Código encontrado.', what: what.branch },
  { id: 'node', status: 'ok', message: 'Node 20.11.1 pronto para este projeto.', what: what.node },
  { id: 'registry', status: 'blocked', code: 'REGISTRY_UNREACHABLE', message: 'registry.example.invalid não respondeu. Se ele fica numa rede privada (da empresa, por VPN), conecte-se a ela; senão confira a internet. As dependências deste commit ainda não foram baixadas.', what: what.registry },
  { id: 'workspace', status: 'pending', message: 'As dependências deste commit são conferidas quando registry.example.invalid responder.', what: what.workspace },
  { id: 'disk', status: 'warn', code: 'DISK_LOW', message: '12 GB livres; recomendado 15 GB. Em Ajustes, Liberar espaço remove o que pode ser refeito.', what: what.disk },
] };
const online = { items: [
  { id: 'branch', status: 'ok', quiet: true, message: 'Código encontrado.', what: what.branch },
  { id: 'node', status: 'ok', message: 'Node 20.11.1 pronto para este projeto.', what: what.node },
  { id: 'registry', status: 'ok', message: 'registry.example.invalid respondeu.', what: what.registry },
  { id: 'workspace', status: 'ok', message: 'Dependências conferidas.', what: what.workspace },
  { id: 'disk', status: 'ok', message: '20 GB livres.', what: what.disk },
] };
const catalog = { prerequisites: [
  { code: 'REGISTRY_ACCESS_REQUIRED', title: 'Download das dependências (npm)', instructions: ['Peça acesso ao time responsável e informe o token em Ajustes.'] },
  { code: 'PROJECT_NETWORK_REQUIRED', title: 'Rede do projeto', instructions: ['Confira a conexão com a internet. Se o registro npm do projeto fica numa rede privada (da empresa, por VPN), conecte-se a ela.'] },
  { code: 'DISK_SPACE_REQUIRED', title: 'Espaço em disco', instructions: ['Libere espaço em Ajustes: o Runner remove só o que pode ser refeito.'] },
] };

async function open(plans = [offline, online]) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, plans, catalog }) => {
    window.__plans = 0;
    window.runner = {
      on: () => () => {},
      invoke: async channel => {
        if (channel === 'catalog.list') return [repository];
        if (channel === 'git.branches') return { current: { name: 'develop', subject: 'ajusta', committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [], tags: [] };
        if (channel === 'contract.read') return { repositoryId: 'app', file: '.mobile-runner.json', version: { branch: 'develop', sha: 'a' }, folderBranch: 'develop', editable: true, present: true, scripts: ['runner:start'],
          contract: { schemaVersion: 3, environments: { dsv: { name: 'DSV', web: { scripts: ['runner:start'], port: 4200 } } } }, availability: { '': { dsv: { web: { available: true } } } } };
        if (channel === 'session.plan') return plans[Math.min(window.__plans++, plans.length - 1)];
        if (channel === 'prerequisites.catalog') return catalog;
        if (channel === 'catalog.pipeline') return { pipeline: {}, detectedPort: null, contract: null };
        if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
        return [];
      },
    };
  }, { repository, plans, catalog });
  await page.goto(server.resolvedUrls.local[0]);
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  await nav.getByRole('button', { name: 'Projetos', exact: true }).click();
  await page.getByRole('button', { name: 'Abrir App' }).click();
  return { app, page, server };
}

test('verificação do projeto: uma causa, um item; ação da rede; nome e "o que é"; sem código para o suporte; reavalia ao voltar a rede', async () => {
  const { app, page, server } = await open();
  try {
    const summary = page.locator('#project-requirements-title');
    await expect(summary).toContainText('Ainda não dá para rodar');
    const rows = page.locator('.requirements [aria-live="polite"] .checks > li');
    await expect(rows).toHaveCount(2);

    const registry = rows.filter({ hasText: 'Download das dependências (npm)' });
    await expect(registry).toHaveCount(1);
    await expect(registry).toContainText('registry.example.invalid não respondeu. Se ele fica numa rede privada (da empresa, por VPN), conecte-se a ela; senão confira a internet. As dependências deste commit ainda não foram baixadas.');
    await expect(registry).toContainText('O Runner baixa as dependências do projeto do registro npm configurado (registry.example.invalid).');
    await expect(registry).toContainText('Confira a conexão com a internet. Se o registro npm do projeto fica numa rede privada');
    await expect(registry).not.toContainText(/token/i);
    await expect(page.getByText('Preparação do app')).toHaveCount(0);

    const disk = rows.filter({ hasText: 'Espaço em disco' });
    await expect(disk).toContainText('12 GB livres; recomendado 15 GB.');
    await expect(disk).toContainText('O espaço livre que o Runner usa para dependências e builds.');
    await expect(page.getByRole('button', { name: 'Abrir Ajustes' })).toHaveCount(1);

    await expect(page.getByText('Detalhes para o suporte')).toHaveCount(0);
    await expect(page.getByText('Código do problema')).toHaveCount(0);
    await expect(page.getByText(/servidor de pacotes/i)).toHaveCount(0);

    await page.locator('.requirements details summary').click();
    await expect(page.locator('.requirements details summary')).toHaveText('Itens verificados (1)');
    await expect(page.locator('.requirements details')).toContainText('Node 20.11.1 pronto para este projeto.');
    await expect(page.locator('.requirements details')).not.toContainText('Código encontrado.');

    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(summary).toContainText('Pronto para rodar');
    expect(await page.evaluate(() => window.__plans)).toBe(2);
    await expect(page.getByText('Abrir Ajustes')).toHaveCount(0);

    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => page.evaluate(() => window.__plans)).toBe(3);
  } finally { await app.close(); await server.close(); }
});

test('verificação do projeto: cada pendência leva ao lugar que a resolve (configuração, variáveis, valor que falta)', async () => {
  const { app, page, server } = await open([{ items: [
    { id: 'stage', status: 'blocked', code: 'STAGE_UNSUPPORTED', message: 'Este ambiente não existe no projeto. Escolha outro ambiente.', what: 'Como o projeto sobe neste ambiente: os passos e o comando de início.' },
    { id: 'config', status: 'blocked', code: 'CONFIG_MISSING', message: 'Falta o valor de API_KEY no ambiente dsv.', what: 'As variáveis do projeto neste ambiente.' },
  ], missingConfig: ['API_KEY'] }]);
  try {
    const rows = page.locator('.requirements [aria-live="polite"] .checks > li');
    await expect(rows).toHaveCount(3);
    const tab = name => page.getByRole('tab', { name, exact: true });
    await rows.filter({ hasText: 'Ambiente' }).getByRole('button', { name: 'Abrir configuração' }).click();
    await expect(tab('Configuração')).toHaveAttribute('aria-selected', 'true');
    await tab('Visão geral').click();
    await rows.filter({ hasText: 'Configuração do ambiente' }).getByRole('button', { name: 'Configurar variáveis' }).click();
    await expect(tab('Variáveis')).toHaveAttribute('aria-selected', 'true');
    await tab('Visão geral').click();
    await rows.filter({ hasText: 'Falta a variável API_KEY' }).getByRole('button', { name: 'Informar valor' }).click();
    await expect(tab('Variáveis')).toHaveAttribute('aria-selected', 'true');
  } finally { await app.close(); await server.close(); }
});

test('verificação do projeto: item com ação de instalar mostra o botão, e com Java faltando a instalação do SDK traz o Java junto', async () => {
  const { app, page, server } = await open([{ items: [
    { id: 'toolchain', status: 'blocked', code: 'TOOLCHAIN_MISSING', message: 'Java não encontrado.', action: { kind: 'install-tool', installId: 'jdk', label: 'Instalar Java' } },
    { id: 'android', status: 'blocked', code: 'TOOLCHAIN_MISSING', message: 'O Android SDK não foi encontrado.', action: { kind: 'install-tool', installId: 'android-sdk', label: 'Instalar Android SDK' } },
  ] }]);
  try {
    await expect(page.getByRole('button', { name: 'Instalar Java', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Instalar Java e Android SDK' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('verificação do projeto: voltar o foco usa o que está guardado; só o clique em Verificar de novo pede respostas novas, no item do Java lento', async () => {
  const { app, page, server } = await open([{ items: [
    { id: 'platform', status: 'warn', code: 'JAVA_SLOW', message: 'Instala e abre em Pixel. O Java demorou para responder.' },
  ] }]);
  try {
    await page.evaluate(() => {
      window.__fresh = [];
      const invoke = window.runner.invoke;
      window.runner.invoke = (channel, payload) => { if (channel === 'session.plan') window.__fresh.push(payload?.fresh === true); return invoke(channel, payload); };
    });
    await page.evaluate(() => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('online')); });
    await expect.poll(() => page.evaluate(() => window.__fresh.length)).toBe(2);
    expect(await page.evaluate(() => window.__fresh)).toEqual([false, false]);
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect.poll(() => page.evaluate(() => window.__fresh.length)).toBe(3);
    expect(await page.evaluate(() => window.__fresh.at(-1))).toBe(true);
  } finally { await app.close(); await server.close(); }
});
