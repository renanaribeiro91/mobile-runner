import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', checkoutPath: '/work/app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } };
const available = { available: true };
const productName = { web: 'Navegador', android: 'Android', ios: 'iPhone' };
const reason = (platform, environment, variant) => ({ available: false, reason: `O arquivo do projeto não configura ${productName[platform]} para o ambiente "${environment}" na variante "${variant}".` });
const cell = (variant, environment, web, android, ios) => ({ web: web ? available : reason('web', environment, variant), android: android ? available : reason('android', environment, variant),
  ios: ios ? available : reason('ios', environment, variant) });
const withVariants = { stages: { dsv: {}, prd: {} }, platforms: { web: {}, android: {} }, variants: ['carrinho', 'loja'],
  contract: { names: { environments: { dsv: 'Desenvolvimento local', prd: 'Produção' }, variants: { carrinho: 'Carrinho', loja: 'Loja' } },
    availability: { carrinho: { dsv: cell('carrinho', 'dsv', true, true, true), prd: cell('carrinho', 'prd', false, true, true) }, loja: { dsv: cell('loja', 'dsv', true, false, false), prd: cell('loja', 'prd', false, false, false) } }, provides: null, requires: [] } };
const plain = { stages: repository.manifest.stages, platforms: repository.manifest.platforms, variants: [] };
const refs = { current: { name: 'feat/mobile-runner', subject: 'contrato', committedAt: new Date().toISOString(), unpushed: false, dirty: false },
  branches: [{ name: 'feat/mobile-runner', subject: 'contrato', committedAt: new Date().toISOString(), unpushed: false }, { name: 'develop', subject: 'base', committedAt: new Date().toISOString(), unpushed: false }], tags: [] };
const offer = (id, name, running) => ({ repositoryId: id, name, label: name, startable: true, current: { branch: 'main', changes: 2 }, running: running ? [{ id: `s-${id}`, version: { sourceMode: 'local' }, branch: 'main', port: 4201, since: new Date().toISOString(), users: [] }] : [] });

const rowsFor = extra => [...(extra.providerRepo ? [{ name: 'remote:carrinho', variable: 'MFE_CARRINHO_URL', providers: [offer('carrinho', 'Carrinho', !extra.idle), ...(extra.duplicate ? [offer('carrinho2', 'Carrinho 2', false)] : [])] }] : []),
  ...(extra.second ? [{ name: 'remote:pagamentos', variable: 'MFE_PAGAMENTOS_URL', providers: [offer('pagamentos', 'Pagamentos', true)] }] : []),
  ...(extra.none ? [{ name: 'remote:cartao', variable: 'MFE_CARTAO_URL', providers: [] }] : []),
  ...(extra.many ? Array.from({ length: 6 }, (_, index) => ({ name: `remote:modulo${index}`, variable: `MFE_MODULO${index}_URL`, providers: [offer(`modulo${index}`, `Modulo ${index}`, false)] })) : [])].filter(row => row.providers.length);

async function open(extra = {}) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, withVariants, plain, refs, rows, extra }) => {
    window.__calls = []; window.__listeners = [];
    window.runner = { on: listener => { window.__listeners.push(listener); return () => {}; }, invoke: async (channel, payload) => {
      window.__calls.push({ channel, payload });
      if (channel === 'catalog.list') return [repository, ...(extra.hosts ? [{ ...repository, id: 'loja', manifest: { ...repository.manifest, displayName: 'Loja' } }] : []), ...(extra.providerRepo ? [{ id: 'carrinho', defaultBranch: 'main', manifest: { displayName: 'Carrinho', stages: { local: {} }, platforms: { web: {} }, variants: [] } }, ...(extra.second ? [{ id: 'pagamentos', defaultBranch: 'main', manifest: { displayName: 'Pagamentos', stages: { local: {} }, platforms: { web: {} }, variants: [] } }] : [])] : [])];
      if (channel === 'git.branches') return payload.find ? { commit: { sha: 'abc1234def5678', subject: 'achado', author: 'Ana', committedAt: new Date().toISOString() } } : window.__refs ?? refs;
      if (channel === 'session.options' && extra.slow && payload.sourceMode === 'ref') await new Promise(resolve => setTimeout(resolve, 700));
      if (channel === 'session.options' && extra.unreadable) return { ...plain, unreadable: 'Linha 3, "environments": a propriedade não existe aqui.' };
      if (channel === 'session.options') return payload.repositoryId !== 'app' ? plain : payload.ref === 'develop' ? (extra.noConfig ? { stages: {}, platforms: {}, variants: [], noConfiguration: true } : plain) : withVariants;
      if (channel === 'session.stop') { window.__stopped = true; return { id: payload.sessionId, state: 'STOPPING' }; }
      if (channel === 'session.linkable') return (extra.providerRepo || extra.none || extra.many) && (payload.repositoryId === 'app' || extra.hosts && payload.repositoryId === 'loja') ? (window.__stopped ? rows.map(row => ({ ...row, providers: row.providers.map(item => ({ ...item, running: [] })) })) : rows) : [];
      if (channel === 'contract.read') return { repositoryId: 'app', file: '.mobile-runner.json', version: { mode: 'local', branch: 'feat/mobile-runner', sha: 'a' }, folderBranch: 'feat/mobile-runner', editable: true, present: false, contract: null, scripts: [] };
      if (channel === 'session.plan') return { status: 'READY', planDigest: 'a'.repeat(64), commitSha: 'b'.repeat(40), items: [] };
      if (channel === 'session.start') return { id: 'd34db33f-0000-4000-8000-000000000000', state: 'STARTING' };
      return [];
    } };
  }, { repository, withVariants, plain, refs, rows: rowsFor(extra), extra });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('button', { name: 'Nova sessão' }).click();
  return { app, server, page, section: page.getByRole('region', { name: 'Nova sessão' }), calls: name => page.evaluate(channel => window.__calls.filter(call => call.channel === channel).map(call => call.payload), name) };
}

test('as escolhas vêm da tabela da versão: nomes, variantes e plataforma desabilitada com o motivo', async () => {
  test.skip(process.platform !== 'darwin', 'só no macOS: a tela oferece o iPhone');
  const { app, server, page, section, calls } = await open();
  try {
    await expect(section.getByRole('radio', { name: 'Desenvolver' })).toBeChecked();
    await expect(section.getByLabel('Ambiente', { exact: true }).locator('option')).toHaveText(['Desenvolvimento local', 'Produção']);
    await expect(section.getByLabel('Variante', { exact: true }).locator('option')).toHaveText(['Carrinho', 'Loja']);
    await expect(section.getByRole('radio', { name: 'Navegador' })).toBeEnabled();
    await expect(section.getByRole('radio', { name: 'Android' })).toBeEnabled();
    await section.getByLabel('Ambiente', { exact: true }).selectOption('prd');
    await expect(section.getByRole('radio', { name: 'Navegador' })).toBeDisabled();
    await expect(section.getByRole('radio', { name: 'Android' })).toBeChecked();
    await expect(section.getByText('O arquivo do projeto não configura Navegador para o ambiente "prd"', { exact: false })).toBeVisible();
    await expect(section.locator('label[title]', { hasText: 'Navegador' })).toHaveAttribute('title', /não configura Navegador para o ambiente/);
    await section.getByLabel('Variante', { exact: true }).selectOption('loja');
    await expect(section.getByRole('radio', { name: 'Android' })).toBeDisabled();
    await section.getByLabel('Ambiente', { exact: true }).selectOption('dsv');
    await expect(section.getByRole('radio', { name: 'Navegador' })).toBeChecked();
    // A mesma razão para duas plataformas vira uma frase só, não a mesma linha repetida.
    await expect(section.getByText('não configura Android nem iPhone para o ambiente "dsv"', { exact: false })).toBeVisible();
    await expect(section.getByText(/não configura (Android|iPhone) para/)).toHaveCount(0);
    await section.getByRole('button', { name: 'Como configurar' }).click();
    await expect(page.getByRole('button', { name: 'Configurar o projeto' })).toHaveAttribute('aria-current', 'page');

    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Nova sessão' }).click();
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await section.getByRole('combobox', { name: 'Branch ou tag' }).click();
    await page.getByRole('listbox', { name: 'Versões' }).getByRole('option', { name: 'develop' }).click();
    await expect(section.getByLabel('Variante', { exact: true })).toHaveCount(0);
    await expect(section.getByLabel('Ambiente', { exact: true })).toHaveCount(0);
    await expect.poll(async () => (await calls('session.options')).map(call => call.ref)).toContain('develop');
  } finally { await app.close(); await server.close(); }
});

test('versão sem configuração: plataformas desabilitadas, e só a frase, sem apontar outras branches', async () => {
  const { app, server, page, section } = await open({ noConfig: true });
  try {
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await section.getByRole('combobox', { name: 'Branch ou tag' }).click();
    await page.getByRole('listbox', { name: 'Versões' }).getByRole('option', { name: 'develop' }).click();
    await expect(section.getByText('Esta branch não tem configuração.')).toBeVisible();
    await expect(section.getByRole('radio', { name: 'Navegador' })).toHaveCount(0);
    await expect(section.getByLabel('Ambiente', { exact: true })).toHaveCount(0);
    await expect(section.locator('.start-bar button')).toBeDisabled();
    await expect(section.getByRole('group', { name: 'Projetos ligados' })).toHaveCount(0);
    await expect(section.getByText(/Já configurada em/)).toHaveCount(0);
    await expect(section.getByRole('button', { name: 'Como configurar' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

const inBranch = section => section.getByRole('radio', { name: 'Testar uma branch' }).check();
const source = (section, name) => section.getByRole('combobox', { name: `De onde vem ${name}`, exact: true });
const flip = async (section, name) => { const choice = source(section, name); await choice.selectOption((await choice.inputValue()) === 'local' ? 'published' : 'local'); };

test('"Projetos ligados" só aparece quando o projeto pede algo; em execução vem ligado e a escolha vai em links', async () => {
  const without = await open();
  try { await expect(without.section.getByRole('group', { name: 'Projetos ligados' })).toHaveCount(0); } finally { await without.app.close(); await without.server.close(); }
  const { app, server, section, calls } = await open({ providerRepo: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(source(section, 'Carrinho').locator('option')).toHaveText(['Seu código', 'Endereço publicado']);
    await expect(source(section, 'Carrinho')).toHaveValue('local');
    await expect(section.getByTestId('link-folder')).toHaveText('main · local · 2 alterações');
    await expect(section.getByLabel('Versão de Carrinho')).toHaveCount(0);
    await expect(section.locator('.link-row', { hasText: 'Carrinho' }).getByText('em execução', { exact: true })).toBeVisible();
    await flip(section, 'Carrinho');
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toBeUndefined();
    await flip(section, 'Carrinho');
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toEqual([{ repositoryId: 'carrinho', sourceMode: 'local' }]);
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.remoteUrls).toBeUndefined();
  } finally { await app.close(); await server.close(); }
});

test('projeto que não está rodando vem desligado, e ligado diz que inicia com a sessão', async () => {
  const { app, server, section, calls } = await open({ providerRepo: true, idle: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(source(section, 'Carrinho')).toHaveValue('published');
    await expect(section.getByLabel('Versão de Carrinho')).toHaveCount(0);
    await flip(section, 'Carrinho');
    await expect(section.getByTestId('link-folder')).toHaveText('main · local · 2 alterações');
    await expect(section.getByLabel('Versão de Carrinho')).toHaveCount(0);
    await expect(section.locator('.link-row', { hasText: 'Carrinho' }).getByText('inicia com a sessão', { exact: true })).toBeVisible();
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toEqual([{ repositoryId: 'carrinho', sourceMode: 'local' }]);
  } finally { await app.close(); await server.close(); }
});

test('provedor rodando: a linha diz versão, porta e desde quando, e que vai usar a que já roda', async () => {
  const { app, server, section } = await open({ providerRepo: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(section.getByTestId('link-fact')).toHaveText(/^Rodando: main · local · porta 4201 · desde \d{2}:\d{2}\. Vai usar a que já está rodando\.$/);
  } finally { await app.close(); await server.close(); }
});

test('projeto desligado com o provedor rodando: a linha diz que ele continua e não afeta o app, e Parar é opcional e pede confirmação', async () => {
  const { app, server, section, calls } = await open({ providerRepo: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(source(section, 'Carrinho')).toHaveValue('local');
    await flip(section, 'Carrinho');
    const fact = section.getByTestId('link-fact');
    await expect(fact).toContainText(/^Continua rodando: main · local · porta 4201 · desde \d{2}:\d{2}\. Não afeta este app, que usa o endereço dele\./);
    expect(await calls('session.stop')).toEqual([]);
    await fact.getByRole('button', { name: 'Parar' }).click();
    await section.page().getByRole('button', { name: 'Parar', exact: true }).last().click();
    await expect.poll(async () => await calls('session.stop')).toEqual([{ sessionId: 's-carrinho' }]);
    await expect(fact).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('outra versão escolhida: a linha mostra a que roda e que ela continua', async () => {
  const { app, server, section } = await open({ providerRepo: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await inBranch(section);
    await section.getByLabel('Versão de Carrinho').click();
    await section.getByRole('option', { name: 'develop' }).click();
    await expect(section.getByTestId('link-fact')).toHaveText(/^Rodando em outra versão: main · local · porta 4201 · desde \d{2}:\d{2}\. Ela continua rodando\.$/);
  } finally { await app.close(); await server.close(); }
});

test('a versão do projeto ligado se escolhe na linha, e a branch da pasta é relida quando a janela volta', async () => {
  const { app, server, page, section, calls } = await open({ providerRepo: true, idle: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(section.getByText(/^feat\/mobile-runner · última alteração “contrato”/)).toBeVisible();
    await page.evaluate(() => { window.__refs = { current: { name: 'outra-branch', subject: 'novo', committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [{ name: 'develop', subject: 'base', committedAt: new Date().toISOString(), unpushed: false }], tags: [] }; window.dispatchEvent(new Event('focus')); });
    await expect(section.getByText(/^outra-branch · última alteração “novo”/)).toBeVisible();
    await inBranch(section);
    await flip(section, 'Carrinho');
    await section.getByLabel('Versão de Carrinho').click();
    await expect(section.getByText('Na pasta')).toBeVisible();
    await section.getByRole('option', { name: 'develop' }).click();
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toEqual([{ repositoryId: 'carrinho', sourceMode: 'ref', ref: 'develop' }]);
  } finally { await app.close(); await server.close(); }
});

test('vários itens: uma linha para cada, independentes', async () => {
  const { app, server, section, calls } = await open({ providerRepo: true, second: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(source(section, 'Carrinho')).toHaveValue('local');
    await expect(source(section, 'Pagamentos')).toHaveValue('local');
    await flip(section, 'Carrinho');
    await expect(source(section, 'Pagamentos')).toHaveValue('local');
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toEqual([{ repositoryId: 'pagamentos', sourceMode: 'local' }]);
  } finally { await app.close(); await server.close(); }
});

test('dois projetos oferecem o mesmo item: nada vem ligado e a pessoa escolhe em uma lista', async () => {
  const { app, server, section, calls } = await open({ providerRepo: true, duplicate: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(source(section, 'Carrinho')).toHaveValue('published');
    await section.getByLabel('Projeto que oferece Carrinho').selectOption('carrinho2');
    await flip(section, 'Carrinho 2');
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.plan')).at(-1)?.links).toEqual([{ repositoryId: 'carrinho2', sourceMode: 'local' }]);
  } finally { await app.close(); await server.close(); }
});

test('item que nenhum projeto cadastrado oferece não ganha linha, e sem nenhuma linha a seção some', async () => {
  const { app, server, section } = await open({ none: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(section.getByRole('group', { name: 'Projetos ligados' })).toHaveCount(0);
    await expect(section.getByText('não cadastrado')).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('Iniciar abre a tela da sessão', async () => {
  const { app, server, page, section, calls } = await open();
  try {
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.start')).length).toBe(1);
    await expect(page.getByRole('heading', { name: 'Sessões', level: 1 })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('contrato ilegível: avisa com o motivo e a ação, em vez de cair no cadastro em silêncio', async () => {
  const { app, server, section } = await open({ unreadable: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(section.getByText('A configuração desta versão não pôde ser lida: Linha 3, "environments": a propriedade não existe aqui.')).toBeVisible();
    await expect(section.getByRole('button', { name: 'Abrir configuração' })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('trocar o modo mostra o carregando e nunca o conteúdo da chave anterior; voltar não pergunta de novo', async () => {
  const { app, server, section, calls } = await open({ slow: true });
  try {
    const stage = section.getByLabel('Ambiente', { exact: true });
    await expect(stage).toBeVisible();
    const before = (await calls('session.options')).length;
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await expect(stage).toHaveCount(0);
    await expect(section.locator('.skeleton')).toBeVisible();
    await expect(section.locator('.start-bar button')).toBeDisabled();
    await expect(stage).toBeVisible({ timeout: 4000 });
    const asked = (await calls('session.options')).length;
    expect(asked).toBe(before + 1);
    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await expect(stage).toBeVisible({ timeout: 100 });
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await expect(stage).toBeVisible({ timeout: 100 });
    expect((await calls('session.options')).length).toBe(asked);
  } finally { await app.close(); await server.close(); }
});

test('entrar e sair das sessões várias vezes, com projeto e modo trocados, nunca trava a plataforma', async () => {
  const { app, server, page, section } = await open({ providerRepo: true });
  const nav = page.getByRole('navigation', { name: 'Navegação principal' });
  try {
    const stage = section.getByLabel('Ambiente', { exact: true });
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await expect(stage).toBeVisible();
    await section.getByRole('radio', { name: 'Testar uma branch' }).check();
    await section.getByRole('combobox', { name: 'Branch ou tag', exact: true }).click();
    await page.getByRole('listbox', { name: 'Versões' }).getByRole('option', { name: 'develop' }).click();
    await expect(stage).toHaveCount(0);
    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await expect(section.getByRole('radio', { name: 'Navegador' })).toBeEnabled();
    for (let round = 0; round < 3; round++) {
      const project = round % 2 ? 'app' : 'carrinho';
      await nav.getByRole('button', { name: 'Sessões', exact: true }).click();
      await nav.getByRole('button', { name: 'Nova sessão' }).click();
      await expect(section.getByRole('radio', { name: 'Navegador' })).toBeEnabled();
      if (round === 0) await expect(stage).toBeVisible();
      await section.getByLabel('Projeto', { exact: true }).selectOption(project);
      await expect(section.getByRole('radio', { name: 'Navegador' })).toBeEnabled();
      if (project === 'app') await expect(section.getByRole('radio', { name: 'Android' })).toBeEnabled();
      await section.getByRole('radio', { name: 'Navegador' }).check();
      await expect(section.getByRole('radio', { name: 'Navegador' })).toBeChecked();
    }
  } finally { await app.close(); await server.close(); }
});

test('com mais de 4 projetos ligados a lista mostra 4 e "Ver todos" traz o resto', async () => {
  const { app, server, section } = await open({ many: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    const group = section.getByRole('group', { name: 'Projetos ligados' });
    await expect(group.locator('.link-row')).toHaveCount(4);
    await group.getByRole('button', { name: 'Ver todos (6)' }).click();
    await expect(group.locator('.link-row')).toHaveCount(6);
    await expect(group.getByRole('button', { name: /Ver todos/ })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('um SHA colado na versão do projeto ligado procura o commit nesse projeto; a lista fecha quando o foco sai pelo Tab', async () => {
  const { app, server, page, section, calls } = await open({ providerRepo: true, idle: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await inBranch(section);
    await flip(section, 'Carrinho');
    const version = section.getByLabel('Versão de Carrinho');
    await version.click();
    await version.fill('abc1234def');
    await expect(section.getByRole('option', { name: /abc1234.*achado/ })).toBeVisible();
    expect((await calls('git.branches')).filter(call => call.find)).toEqual([{ repositoryId: 'carrinho', find: 'abc1234def' }]);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('listbox', { name: 'Versões' })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('a versão escolhida de um projeto ligado vale só para o projeto em que foi escolhida', async () => {
  const { app, server, page, section } = await open({ providerRepo: true, hosts: true });
  try {
    const project = section.getByLabel('Projeto', { exact: true }), version = section.getByLabel('Versão de Carrinho');
    await project.selectOption('app');
    await inBranch(section);
    await version.click();
    await page.getByRole('listbox', { name: 'Versões' }).getByRole('option', { name: 'develop' }).click();
    await expect(version).toHaveValue('develop');
    await project.selectOption('loja');
    await inBranch(section);
    await expect(version).toHaveValue('main · local · 2 alterações');
    await project.selectOption('app');
    await source(section, 'Carrinho').selectOption('local');
    await expect(version).toHaveValue('develop');
  } finally { await app.close(); await server.close(); }
});

test('em Desenvolver o projeto ligado roda sempre da pasta dele: a branch escolhida em Testar uma branch não vem junto', async () => {
  const { app, server, section, calls } = await open({ providerRepo: true });
  try {
    await section.getByLabel('Projeto', { exact: true }).selectOption('app');
    await inBranch(section);
    await section.getByLabel('Versão de Carrinho').click();
    await section.getByRole('option', { name: 'develop' }).click();
    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await expect(section.getByTestId('link-folder')).toHaveText('main · local · 2 alterações');
    await expect(section.getByLabel('Versão de Carrinho')).toHaveCount(0);
    await inBranch(section);
    await expect(section.getByLabel('Versão de Carrinho')).toHaveValue('develop');
    await section.getByRole('radio', { name: 'Desenvolver' }).check();
    await section.locator('.start-bar button').click();
    await expect.poll(async () => (await calls('session.start')).at(-1)?.intent?.links).toEqual([{ repositoryId: 'carrinho', sourceMode: 'local' }]);
  } finally { await app.close(); await server.close(); }
});
