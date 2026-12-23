import { test, expect, _electron as electron } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from './renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', checkoutPath: '/work/app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {}, prd: {} }, platforms: { web: {}, android: {} }, variants: [] } };
const contract = {
  schemaVersion: 3, node: '18.20.2',
  environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['config:dsv', 'start'], port: 4200 }, android: { scripts: ['build:android'], flavor: 'dsv' } }, prd: { name: 'Produção', android: { scripts: ['build:prd'] } } },
  variables: [{ name: 'API_URL' }, { name: 'FULLSTORY_ORG_ID', environments: ['prd'] }],
  provides: { name: 'remote:carrinho', path: '/remoteEntry.js' }, requires: [{ name: 'remote:login', variable: 'LOGIN_URL' }],
};
const draft = { schemaVersion: 3, environments: { dsv: { name: 'dsv', web: { scripts: ['start'] } } } };
const scripts = ['start', 'config:dsv', 'build:android', 'build:prd', 'lint'];
const refs = { current: { name: 'feat/x', subject: 's', committedAt: new Date().toISOString(), unpushed: false, dirty: false },
  branches: [{ name: 'feat/x', subject: 's', committedAt: new Date().toISOString(), unpushed: false }, { name: 'develop', subject: 'b', committedAt: new Date().toISOString(), unpushed: false }], tags: [] };

async function open(scenario = 'file', changes = {}) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, contract, draft, scripts, refs, scenario }) => {
    window.__calls = []; window.__vault = new Set(['API_URL']);
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      window.__calls.push({ channel, payload });
      if (channel === 'catalog.list') return [repository];
      if (channel === 'git.branches') return refs;
      if (channel === 'contract.read') {
        const local = payload.sourceMode === 'local';
        const base = { repositoryId: 'app', file: '.mobile-runner.json', version: { mode: payload.sourceMode, branch: local ? 'feat/x' : payload.ref, sha: window.__sha ?? 'a' }, folderBranch: 'feat/x', editable: local, scripts, };
        return scenario === 'draft' ? { ...base, present: false, contract: null, draft: { contract: draft, notes: [] } } : { ...base, present: true, contract: window.__contract ?? contract };
      }
      if (channel === 'contract.save') {
        if (scenario === 'rejects') throw new Error(JSON.stringify({ code: 'PROJECT_CONTRACT_INVALID', prerequisites: [], problem: 'Linha 7, "environments.dsv.windows": a plataforma não existe aqui. Use web, android ou ios.' }));
        return { saved: true, file: '.mobile-runner.json', branch: 'feat/x', missingScripts: [] };
      }
      if (channel === 'secrets.status' && window.__vaultDown) throw new Error(JSON.stringify({ code: 'CORE_FAILURE', prerequisites: [] }));
      if (channel === 'secrets.status') return { keys: [...window.__vault].filter(key => payload.scope.endsWith('/dsv') ? key === 'API_URL' : true) };
      if (channel === 'secrets.set') { window.__vault.add(payload.key); return { saved: true }; }
      if (channel === 'files.pick') return { paths: ['/Users/eu/time/prd.env'] };
      if (channel === 'secrets.importEnv') { window.__vault.add('FULLSTORY_ORG_ID'); return { imported: ['FULLSTORY_ORG_ID'], undeclared: ['SO_NO_ARQUIVO'] }; }
      if (channel === 'secrets.exportEnv') return { file: '/data/exports/app-prd.env', count: 1, skipped: [] };
      if (channel === 'secrets.reveal') return { value: 'valor-salvo' };
      if (channel === 'session.plan') return { status: 'BLOCKED', planDigest: null, items: [] };
      return [];
    } };
  }, { repository, contract: { ...contract, ...changes }, draft, scripts, refs, scenario });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
  await page.getByRole('button', { name: 'Abrir App' }).click();
  return { app, server, page, calls: name => page.evaluate(channel => window.__calls.filter(call => call.channel === channel).map(call => call.payload), name) };
}

const editorOf = page => page.getByRole('tabpanel', { name: 'Configuração' }).getByLabel('Arquivo .mobile-runner.json');
const openConfig = async page => { await page.getByRole('tab', { name: 'Configuração' }).click(); return page.getByRole('tabpanel', { name: 'Configuração' }); };
const openVariables = async page => { await page.getByRole('tab', { name: 'Variáveis' }).click(); return page.getByRole('tabpanel', { name: 'Variáveis' }); };

test('Configuração mostra o JSON formatado e salva o que a pessoa editou; as abas são Visão geral, Configuração, Variáveis e Telas conhecidas, sem seletor de script', async () => {
  const { app, server, page, calls } = await open();
  try {
    await expect(page.getByRole('tab')).toHaveText(['Visão geral', 'Configuração', 'Variáveis', 'Telas conhecidas']);
    const panel = await openConfig(page);
    const editor = editorOf(page);
    await expect(editor).toHaveValue(JSON.stringify(contract, null, 2) + '\n');
    await expect(panel.getByRole('combobox')).toHaveCount(0);
    const save = panel.getByRole('button', { name: 'Salvar no projeto' });
    await expect(save).toBeDisabled();
    await editor.fill(JSON.stringify({ ...contract, node: '22' }, null, 2));
    await expect(save).toBeEnabled();
    await expect(panel.getByRole('button', { name: 'Desfazer alterações' })).toBeVisible();
    await save.click();
    await expect(panel.getByRole('status')).toHaveText('Salvo em .mobile-runner.json da branch feat/x. Faça o commit quando quiser.');
    await page.waitForTimeout(1200);
    await expect(panel.getByRole('status')).toHaveText('Salvo em .mobile-runner.json da branch feat/x. Faça o commit quando quiser.');
    expect((await calls('contract.save')).at(-1)).toMatchObject({ repositoryId: 'app', sourceMode: 'local', contract: { node: '22' } });
    expect((await new AxeBuilder({ page }).setLegacyMode().analyze()).violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);
  } finally { await app.close(); await server.close(); }
});

test('sem arquivo: o editor já traz o modelo e Criar configuração grava o modelo', async () => {
  const { app, server, page, calls } = await open('draft');
  try {
    const overview = page.getByRole('tabpanel', { name: 'Visão geral' });
    await expect(overview.getByText('Esta branch não tem configuração.')).toBeVisible();
    await overview.getByRole('button', { name: 'Criar configuração' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Configuração' });
    await expect(editorOf(page)).toHaveValue(JSON.stringify(draft, null, 2) + '\n');
    await expect(panel.getByText('Configurada em')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Criar configuração' }).click();
    await expect.poll(async () => (await calls('contract.save')).at(-1)?.contract).toEqual(draft);
  } finally { await app.close(); await server.close(); }
});

test('JSON com vírgula sobrando: mostra a linha e a coluna, não salva e mantém o texto', async () => {
  const { app, server, page, calls } = await open();
  try {
    const panel = await openConfig(page);
    await editorOf(page).fill('{"a":1,}');
    await panel.getByRole('button', { name: 'Salvar no projeto' }).click();
    await expect(panel.getByRole('alert')).toContainText('Linha 1, coluna 8:');
    await expect(editorOf(page)).toHaveValue('{"a":1,}');
    expect(await calls('contract.save')).toHaveLength(0);
  } finally { await app.close(); await server.close(); }
});

test('JSON válido que o validador recusa: mostra a frase com o campo e mantém o texto', async () => {
  const { app, server, page } = await open('rejects');
  try {
    const panel = await openConfig(page);
    const typed = JSON.stringify({ ...contract, node: '22' }, null, 2);
    await editorOf(page).fill(typed);
    await panel.getByRole('button', { name: 'Salvar no projeto' }).click();
    await expect(panel.getByRole('alert')).toHaveText('"environments.dsv.windows": a plataforma não existe aqui. Use web, android ou ios.');
    await expect(editorOf(page)).toHaveValue(typed);
  } finally { await app.close(); await server.close(); }
});

test('outra versão é só leitura e diz como editar', async () => {
  const { app, server, page, calls } = await open();
  try {
    await page.getByRole('combobox', { name: 'Versão' }).click();
    await page.getByRole('listbox', { name: 'Versões' }).getByRole('option', { name: 'develop' }).click();
    const panel = await openConfig(page);
    await expect(panel.getByText('Somente leitura. Para editar, deixe a pasta do projeto na branch develop.')).toBeVisible();
    await expect(editorOf(page)).toHaveAttribute('readonly', '');
    await expect(panel.getByRole('button', { name: 'Salvar no projeto' })).toHaveCount(0);
    expect((await calls('contract.read')).at(-1)).toMatchObject({ sourceMode: 'ref', ref: 'develop' });
  } finally { await app.close(); await server.close(); }
});

test('Importar de arquivo grava pelo núcleo o arquivo escolhido e diz quais vieram e o que o projeto não declara; Exportar para arquivo mostra o arquivo', async () => {
  const { app, server, page, calls } = await open();
  try {
    const panel = await openVariables(page);
    await panel.getByLabel('Ambiente', { exact: true }).selectOption('prd');
    await panel.getByRole('button', { name: 'Importar de arquivo' }).click();
    await expect.poll(async () => (await calls('secrets.importEnv')).at(-1)).toMatchObject({ repositoryId: 'app', stage: 'prd', sourceMode: 'local', path: '/Users/eu/time/prd.env' });
    await expect(panel.getByRole('status').first()).toHaveText('1 valor importado de prd.env.');
    await expect(panel.getByRole('status').nth(1)).toHaveText('Não chega ao projeto, porque ele não declara: SO_NO_ARQUIVO. Se o projeto usa, declare em variables, na aba Configuração.');
    await panel.getByRole('button', { name: 'Exportar para arquivo' }).click();
    await expect(panel.getByRole('status').first()).toHaveText('1 valor exportado para app-prd.env.');
    expect((await calls('files.reveal')).at(-1)).toEqual({ path: '/data/exports/app-prd.env' });
  } finally { await app.close(); await server.close(); }
});

test('Variáveis: nomes do arquivo por ambiente, valor mascarado, o olho mostra o valor salvo e Salvar guarda no cofre', async () => {
  const { app, server, page, calls } = await open();
  try {
    const panel = await openVariables(page);
    await expect(panel.getByLabel('Ambiente', { exact: true })).toHaveValue('dsv');
    await expect(panel.locator('.variable-row code', { hasText: 'API_URL' })).toBeVisible();
    const saved = panel.getByLabel('Valor de API_URL', { exact: true });
    await panel.getByRole('button', { name: 'Mostrar valor de API_URL' }).click();
    await expect(saved).toHaveValue('valor-salvo');
    await expect(saved).toHaveAttribute('type', 'text');
    await expect(panel.getByRole('button', { name: 'Salvar API_URL' })).toBeDisabled();
    await panel.getByRole('button', { name: 'Ocultar valor de API_URL' }).click();
    await expect(saved).toHaveValue('');
    await expect(panel.locator('.variable-row code', { hasText: 'FULLSTORY_ORG_ID' })).toHaveCount(0);
    await panel.getByLabel('Ambiente', { exact: true }).selectOption('prd');
    const value = panel.getByLabel('Valor de FULLSTORY_ORG_ID', { exact: true });
    await expect(value).toHaveAttribute('type', 'password');
    await value.fill('abc');
    await panel.getByRole('button', { name: 'Salvar FULLSTORY_ORG_ID' }).click();
    await expect.poll(async () => (await calls('secrets.set')).at(-1)).toEqual({ scope: 'app/prd', key: 'FULLSTORY_ORG_ID', value: 'abc' });
    expect((await calls('secrets.reveal')).at(-1)).toEqual({ scope: 'app/dsv', key: 'API_URL' });
  } finally { await app.close(); await server.close(); }
});

test('nome de variável comprido quebra a linha e não passa da tela', async () => {
  const { app, server, page } = await open('file', { variables: [{ name: 'DATAPOWER_PRIVATE_ENCRYPT_KEY_COM_UM_NOME_BEM_COMPRIDO_MESMO' }] });
  try {
    await page.setViewportSize({ width: 900, height: 700 });
    const panel = await openVariables(page);
    const row = panel.locator('.variable-row').first();
    const [rowBox, codeBox] = [await row.boundingBox(), await row.locator('code').boundingBox()];
    expect(codeBox.x + codeBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  } finally { await app.close(); await server.close(); }
});

test('Configuração: a edição não salva sobrevive à troca de aba e à releitura do arquivo; Esc solta o Tab para sair do campo', async () => {
  const { app, server, page } = await open();
  try {
    await openConfig(page);
    const editor = editorOf(page);
    await editor.fill('{"em":"edicao"}');
    await expect(page.getByText('Para sair do campo com o Tab, aperte Esc antes.')).toBeVisible();
    await openVariables(page);
    await openConfig(page);
    await expect(editor).toHaveValue('{"em":"edicao"}');
    await page.evaluate(() => { window.__sha = 'b'; window.__contract = { schemaVersion: 3, node: '20.1.0', environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['start'], port: 4200 } } } }; window.dispatchEvent(new Event('focus')); });
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue('{"em":"edicao"}');
    await page.getByRole('button', { name: 'Desfazer alterações' }).click();
    await expect(editor).toHaveValue(/20\.1\.0/);
    await editor.click();
    await page.keyboard.press('Tab');
    await expect(editor).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(editor).not.toBeFocused();
    await expect(page.getByText('Para sair do campo com o Tab, aperte Esc antes.')).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('Variáveis: se o cofre não puder ser lido, a linha diz isso em vez de Vazia e Exportar para arquivo não fica desabilitado', async () => {
  const { app, server, page } = await open();
  try {
    await page.evaluate(() => { window.__vaultDown = true; });
    const panel = await openVariables(page);
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(panel.getByText('Não foi possível ler', { exact: true })).toHaveCount(1);
    await expect(panel.getByText('Vazia', { exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Exportar para arquivo' })).toBeEnabled();
  } finally { await app.close(); await server.close(); }
});
