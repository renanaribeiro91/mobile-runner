import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 8000 });

const repositories = ['alfa', 'beta', 'gama'].map(name => ({ id: name, checkoutPath: `/work/${name}`, defaultBranch: 'main', manifest: { displayName: name, stages: { dsv: {} }, platforms: { web: {} }, variants: [] } }));
const refs = { current: { name: 'main', subject: 'ajusta', committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [], tags: [] };
const session = (id, repositoryId, state, extra = {}) => ({ id, repositoryId, state, status: state, stage: 'dsv', platform: 'web', createdAt: new Date(Date.now() - 3600000).toISOString(), ...extra });

async function open(sessions) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(({ repositories, refs, sessions }) => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied.push(text); } }, configurable: true });
    window.__storage = [];
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      if (channel === 'catalog.list') return repositories;
      if (channel === 'git.branches') return refs;
      if (channel === 'session.list') return sessions;
      if (channel === 'session.evidence') { if (payload.sessionId.startsWith('4444')) throw new Error(JSON.stringify({ code: 'DISK_FULL', prerequisites: [] })); return { dir: '/dados/evidence/2026-12-16-22222222', files: [], ticket: 'Texto do ticket', attach: ['capturas/a.png', 'capturas/b.png', 'resumo.md'], internal: ['logs.md', 'requisicoes/ (2 arquivos)'] }; }
      if (channel === 'files.reveal') { window.__revealed = payload.path; return { revealed: true }; }
      if (channel === 'inspector.open') return { url: 'http://127.0.0.1:1/', via: 'agent' };
      if (channel === 'inspector.close') return {};
      if (channel === 'inspector.storage') {
        window.__storage.push(payload);
        if (payload.action === 'databases' && payload.kind === 'sqlite' && payload.sessionId.startsWith('5555')) throw new Error(JSON.stringify({ code: 'DATABASE_NOT_READABLE', prerequisites: [], reason: 'O Android só deixa ler o banco de um app instalado como debug: este build é de produção.' }));
        if (payload.action === 'databases' && payload.kind === 'sqlite' && payload.sessionId.startsWith('6666')) return { databases: [] };
        if (payload.action === 'databases') return { databases: payload.kind === 'sqlite' ? [{ name: 'app.db' }] : [] };
        if (payload.action === 'schema') return { tables: [{ name: 'itens' }] };
        if (payload.action === 'query') return { columns: ['id'], rows: [{ id: 1 }], offset: 0, more: false };
        return { items: [] };
      }
      if (channel === 'update.check') return { available: false, current: '1.0.0', latest: '1.0.0' };
      if (channel === 'catalog.pipeline') return { pipeline: {}, detectedPort: null, contract: null };
      if (channel === 'session.options') return { stages: { dsv: {} }, platforms: { web: {} }, variants: [], contract: null };
      return [];
    } };
  }, { repositories, refs, sessions });
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Sessões', exact: true }).click();
  return { app, page, server };
}

test('Sessões: sem nenhuma sessão, "Iniciar sessão" leva à Nova sessão', async () => {
  const { app, page, server } = await open([]);
  try {
    await expect(page.getByRole('heading', { name: 'Nenhuma sessão ainda' })).toBeVisible();
    await page.getByRole('button', { name: 'Iniciar sessão' }).click();
    await expect(page.getByRole('heading', { name: 'Nova sessão', level: 1 })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('Sessões: a busca das sessões anteriores filtra por projeto, branch, versão ou ambiente', async () => {
  const history = Array.from({ length: 12 }, (_, index) => session(`11111111-1111-4111-8111-${String(index).padStart(12, '0')}`, repositories[index % 3].id, 'STOPPED', index === 0 ? { commit: { branch: 'feat/pagamento' } } : {}));
  const { app, page, server } = await open(history);
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    const list = page.getByRole('region', { name: 'Sessões anteriores' });
    await expect(list.getByTestId('session-card')).toHaveCount(12);
    await page.getByPlaceholder('Buscar por projeto, branch, versão ou ambiente').fill('beta');
    await expect(list.getByTestId('session-card')).toHaveCount(4);
    await page.getByPlaceholder('Buscar por projeto, branch, versão ou ambiente').fill('pagamento');
    await expect(list.getByTestId('session-card')).toHaveCount(1);
    await page.getByPlaceholder('Buscar por projeto, branch, versão ou ambiente').fill('');
    await expect(list.getByTestId('session-card')).toHaveCount(12);
  } finally { await app.close(); await server.close(); }
});

test('Sessões: a busca das sessões anteriores aparece mesmo com poucas', async () => {
  const { app, page, server } = await open([session('11111111-1111-4111-8111-000000000001', 'alfa', 'STOPPED')]);
  try {
    await page.getByLabel('Sessão', { exact: true }).selectOption({ label: 'Todas as sessões' });
    await expect(page.getByPlaceholder('Buscar por projeto, branch, versão ou ambiente')).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('Sessões: Mais ações, Copiar endereço copia o endereço do app e avisa', async () => {
  const { app, page, server } = await open([session('22222222-2222-4222-8222-222222222222', 'alfa', 'RUNNING', { serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' })]);
  try {
    await page.getByRole('toolbar', { name: 'Ações da sessão' }).getByLabel('Mais ações').click();
    await page.getByRole('menuitem', { name: 'Copiar endereço' }).click();
    await expect(page.getByText('Endereço copiado.')).toBeVisible();
    expect(await page.evaluate(() => window.__copied)).toEqual(['http://127.0.0.1:4200/']);
  } finally { await app.close(); await server.close(); }
});

test('Sessões: Juntar evidências para o ticket copia o texto, diz o que anexar e abre a pasta, também com a sessão encerrada', async () => {
  const { app, page, server } = await open([session('22222222-2222-4222-8222-222222222222', 'alfa', 'STOPPED')]);
  try {
    await page.getByRole('toolbar', { name: 'Ações da sessão' }).getByLabel('Mais ações').click();
    await page.getByRole('menuitem', { name: 'Juntar evidências para o ticket' }).click();
    const notice = page.getByTestId('ticket-notice');
    await expect(notice).toContainText('Texto do ticket copiado');
    await expect(notice).toContainText('Anexe capturas/ e resumo.md. Não anexe logs.md e requisicoes/');
    expect(await page.evaluate(() => window.__copied)).toEqual(['Texto do ticket']);
    await notice.getByRole('button', { name: 'Mostrar na pasta' }).click();
    expect(await page.evaluate(() => window.__revealed)).toBe('/dados/evidence/2026-12-16-22222222/ticket.md');
    await notice.getByRole('button', { name: 'Fechar aviso' }).click();
    await expect(notice).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('Sessões: evidências que não puderam ser juntadas dizem o motivo', async () => {
  const { app, page, server } = await open([session('44444444-4444-4444-8444-444444444444', 'alfa', 'STOPPED')]);
  try {
    await page.getByRole('toolbar', { name: 'Ações da sessão' }).getByLabel('Mais ações').click();
    await page.getByRole('menuitem', { name: 'Juntar evidências para o ticket' }).click();
    await expect(page.getByText('As evidências não foram juntadas')).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('Inspetor, Armazenamento: um banco SQLite aceita uma consulta SELECT do que a pessoa escreve', async () => {
  const { app, page, server } = await open([session('33333333-3333-4333-8333-333333333333', 'alfa', 'RUNNING', { serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' })]);
  try {
    await page.getByRole('tab', { name: 'Inspetor', exact: true }).click();
    await page.getByRole('tab', { name: 'Armazenamento', exact: true }).click();
    await page.getByRole('button', { name: 'app.db' }).click();
    await page.getByRole('button', { name: /itens/ }).click();
    await page.getByLabel('Consulta SELECT').fill('SELECT id FROM itens');
    await page.getByRole('button', { name: 'Executar' }).click();
    await expect.poll(() => page.evaluate(() => window.__storage.filter(call => call.action === 'query').map(call => call.sql ?? null))).toContain('SELECT id FROM itens');
    await expect(page.getByRole('cell', { name: '1', exact: true })).toBeVisible();
  } finally { await app.close(); await server.close(); }
});

test('Inspetor, Armazenamento: SQLite que não dá para ler mostra o motivo; sem banco e sem problema o grupo nem aparece', async () => {
  const blocked = await open([session('55555555-5555-4555-8555-555555555555', 'alfa', 'RUNNING', { platform: 'android', serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' })]);
  try {
    await blocked.page.getByRole('tab', { name: 'Inspetor', exact: true }).click();
    await blocked.page.getByRole('tab', { name: 'Armazenamento', exact: true }).click();
    await expect(blocked.page.getByText('este build é de produção')).toBeVisible();
    await expect(blocked.page.getByText('SQLite', { exact: true })).toBeVisible();
  } finally { await blocked.app.close(); await blocked.server.close(); }
  const none = await open([session('66666666-6666-4666-8666-666666666666', 'alfa', 'RUNNING', { platform: 'android', serverUrl: 'http://127.0.0.1:4200', readiness: 'HTTP_READY' })]);
  try {
    await none.page.getByRole('tab', { name: 'Inspetor', exact: true }).click();
    await none.page.getByRole('tab', { name: 'Armazenamento', exact: true }).click();
    await expect(none.page.getByText('IndexedDB', { exact: true })).toBeVisible();
    await expect(none.page.getByText('SQLite', { exact: true })).toHaveCount(0);
    await expect(none.page.getByText('Nenhum banco encontrado neste app.')).toHaveCount(1);
  } finally { await none.app.close(); await none.server.close(); }
});
