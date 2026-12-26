import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const FIRST = '56af34d0-2e10-43c3-be1f-0ee54f759a8d';
const SECOND = '66af34d0-2e10-43c3-be1f-0ee54f759a8e';
const nav = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name, exact: true });

async function launch(init, arg) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(init, arg);
  await page.goto(server.resolvedUrls.local[0]);
  return { app, server, page };
}

const sessionsStub = ids => ({ ids, repository: { id: 'app', checkoutPath: '/work/app', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } } });

test('Store: depois que o app recarrega a lista recomeça; com outra página na frente, Store e Desempenho não leem', async () => {
  test.setTimeout(60000);
  const { app, server, page } = await launch(({ ids, repository }) => {
    window.__calls = {};
    const entry = (n, type) => ({ n, type: 'ACTION', t: Date.now(), action: { type } });
    window.__store = { last: 3, actions: [entry(1, 'A1'), entry(2, 'A2'), entry(3, 'A3')] };
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      window.__calls[channel] = (window.__calls[channel] ?? 0) + 1;
      if (channel === 'session.list') return ids.map(id => ({ id, createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'APP_READY', status: 'APP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }));
      if (channel === 'catalog.list') return [repository];
      if (channel === 'inspector.store') return { available: true, instances: 1, last: window.__store.last, actions: window.__store.actions.filter(item => item.n > (payload.since ?? 0)), ...(payload.state ? { state: { carrinho: { itens: 2 } }, diff: [{ path: 'carrinho.itens', kind: 'changed', before: 1, after: 2 }] } : {}) };
      if (channel === 'inspector.performance') return { at: new Date().toISOString(), collected: false, heapUsedBytes: 4194304, domNodes: 10, eventListeners: 1, scriptSeconds: 0.01, layoutSeconds: 0.01 };
      return [];
    } };
  }, sessionsStub([FIRST]));
  try {
    await nav(page, 'Sessões').click();
    await page.getByRole('tab', { name: 'Inspetor' }).click();
    await page.getByRole('tab', { name: 'Store' }).click();
    const actions = page.getByRole('list', { name: 'Ações do store' });
    await expect(actions.getByRole('button')).toHaveCount(3);
    await actions.getByRole('button', { name: /A3/ }).click();
    const format = page.getByRole('group', { name: 'Formato do estado' });
    await expect(format.getByRole('button', { name: 'Formatado' })).toHaveAttribute('aria-pressed', 'true');
    await format.getByRole('button', { name: 'Original' }).click();
    await expect(page.locator('.store-raw')).toHaveText('{\n  "carrinho": {\n    "itens": 2\n  }\n}');
    const changes = page.getByRole('group', { name: 'Formato do que mudou' });
    await expect(page.locator('.store-diff li')).toHaveCount(1);
    await changes.getByRole('button', { name: 'Original' }).click();
    await expect(page.locator('.store-raw').first()).toContainText('"path": "carrinho.itens"');
    await expect(page.locator('.store-diff')).toHaveCount(0);
    await page.evaluate(() => { const entry = (n, type) => ({ n, type: 'ACTION', t: Date.now(), action: { type } }); window.__store = { last: 2, actions: [entry(1, 'B1'), entry(2, 'B2')] }; });
    await expect(actions.getByRole('button')).toHaveText([/B1/, /B2/], { timeout: 8000 });
    await expect(page.getByText('Escolha uma ação para ver o estado depois dela')).toBeVisible();

    await nav(page, 'Projetos').click();
    await page.waitForTimeout(500);
    const quiet = await page.evaluate(() => window.__calls['inspector.store']);
    await page.waitForTimeout(4500);
    expect(await page.evaluate(() => window.__calls['inspector.store']), 'página escondida não lê o store').toBe(quiet);
    await nav(page, 'Sessões').click();
    await expect.poll(() => page.evaluate(() => window.__calls['inspector.store'])).toBeGreaterThan(quiet);

    await page.getByRole('tab', { name: 'Desempenho' }).click();
    await expect.poll(() => page.evaluate(() => window.__calls['inspector.performance'] ?? 0)).toBeGreaterThan(0);
    await nav(page, 'Projetos').click();
    await page.waitForTimeout(500);
    const perf = await page.evaluate(() => window.__calls['inspector.performance']);
    await page.waitForTimeout(4500);
    expect(await page.evaluate(() => window.__calls['inspector.performance']), 'página escondida não mede o desempenho').toBe(perf);
  } finally { await app.close(); await server.close(); }
});

test('a aba aberta continua a mesma ao trocar de sessão', async () => {
  const { app, server, page } = await launch(({ ids, repository }) => {
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'session.list') return ids.map(id => ({ id, createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'APP_READY', status: 'APP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }));
      if (channel === 'catalog.list') return [repository];
      return [];
    } };
  }, sessionsStub([FIRST, SECOND]));
  try {
    await nav(page, 'Sessões').click();
    await page.getByRole('tab', { name: 'Aparelho e rede' }).click();
    await page.getByLabel('Sessão', { exact: true }).selectOption(SECOND);
    await expect(page.getByRole('tab', { name: 'Aparelho e rede' })).toHaveAttribute('aria-selected', 'true');
  } finally { await app.close(); await server.close(); }
});

test('Compartilhar: ao vencer, o link some e a tela diz "Compartilhamento encerrado"', async () => {
  const { app, server, page } = await launch(({ ids, repository }) => {
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'session.list') return ids.map(id => ({ id, createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'APP_READY', status: 'APP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }));
      if (channel === 'catalog.list') return [repository];
      if (channel === 'session.share') return { enabled: true, url: 'http://192.168.0.5:4300/x', qr: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }, expiresAt: new Date(Date.now() + 1500).toISOString() };
      return [];
    } };
  }, sessionsStub([FIRST, SECOND]));
  try {
    await nav(page, 'Sessões').click();
    await page.getByTestId('session-share').click();
    await expect(page.getByRole('link', { name: 'Abrir link' })).toBeVisible();
    await expect(page.getByTestId('share-ended')).toHaveText('Compartilhamento encerrado.', { timeout: 8000 });
    await expect(page.getByRole('link', { name: 'Abrir link' })).toHaveCount(0);
    await expect(page.getByTestId('session-share')).toHaveText('Compartilhar na rede local');
  } finally { await app.close(); await server.close(); }
});

test('Compartilhar: cada sessão guarda o próprio link ao trocar de sessão, e o erro mostra o motivo real', async () => {
  const { app, server, page } = await launch(({ ids, repository, FIRST }) => {
    window.runner = { on: () => () => {}, invoke: async (channel, payload) => {
      if (channel === 'session.list') return ids.map(id => ({ id, createdAt: new Date().toISOString(), repositoryId: 'app', stage: 'dsv', platform: 'web', state: 'APP_READY', status: 'APP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }));
      if (channel === 'catalog.list') return [repository];
      if (channel === 'session.share') {
        if (payload.sessionId !== FIRST) throw new Error(JSON.stringify({ code: 'CORE_FAILURE', prerequisites: [], reason: 'Sem rede local neste computador.' }));
        return payload.enabled ? { enabled: true, url: 'http://192.168.0.5:4300/x', qr: { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>' }, expiresAt: new Date(Date.now() + 600000).toISOString() } : { enabled: false };
      }
      return [];
    } };
  }, { ...sessionsStub([FIRST, SECOND]), FIRST });
  try {
    await nav(page, 'Sessões').click();
    const picker = page.getByLabel('Sessão', { exact: true });
    await picker.selectOption(FIRST);
    await page.getByTestId('session-share').click();
    await expect(page.getByRole('link', { name: 'Abrir link' })).toBeVisible();
    await expect(page.getByTestId('share-text')).toHaveText(/^O celular precisa estar no mesmo Wi-Fi\. Vale até \d{2}:\d{2}\.$/);
    await expect(page.getByRole('toolbar', { name: 'Ações da sessão' }).getByTestId('session-share')).toBeVisible();
    await page.getByTestId('session-stop').click();
    await expect(page.getByRole('dialog', { name: /^Parar / })).toContainText('O compartilhamento na rede local é encerrado.');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
    await picker.selectOption(SECOND);
    await expect(page.getByTestId('session-share')).toHaveText('Compartilhar na rede local');
    await expect(page.getByRole('link', { name: 'Abrir link' })).toHaveCount(0);
    await page.getByTestId('session-share').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Sem rede local neste computador.' })).toBeVisible();
    await picker.selectOption(FIRST);
    await expect(page.getByTestId('session-share')).toHaveText('Parar compartilhamento');
    await expect(page.getByRole('link', { name: 'Abrir link' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Sem rede local' })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('Agentes: conferência lenta não empilha outra, o tempo esgotado não vira "Não conectado", e a falha de liberar fica no item', async () => {
  test.setTimeout(40000);
  const { app, server, page } = await launch(() => {
    window.__calls = {};
    let access = true;
    window.__failAccess = () => { access = false; };
    window.runner = { on: () => () => {}, invoke: async channel => {
      window.__calls[channel] = (window.__calls[channel] ?? 0) + 1;
      if (channel === 'agents.status') { await new Promise(resolve => setTimeout(resolve, 5500)); return { agents: [{ agent: 'claude', state: 'unknown' }] }; }
      if (channel === 'agents.activity') return { active: false, sessions: [] };
      if (channel === 'copiloto.status') return { available: true, state: 'not-installed' };
      if (channel === 'settings.get') return { agentMayAct: true };
      if (channel === 'agents.access') { if (!access) throw new Error('sem resposta'); return { groups: [
        { id: 'computer', name: 'Neste Mac · macOS 26.1', items: [
          { id: 'developer-tools', title: 'Ferramentas de desenvolvedor', purpose: 'Sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador.', where: 'No Mac', state: 'missing', action: 'Liberar' },
          { id: 'screen-recording', title: 'Gravação de Tela', purpose: 'Sem equipe de assinatura, o Runner vê e toca no iPhone pelo Espelhamento do iPhone, que precisa desta permissão.', where: 'No Mac', state: 'missing', action: 'Abrir ajuste', steps: ['Abra Ajustes do Sistema › Privacidade e Segurança › Gravação do Áudio do Sistema e da Tela.'] }] },
        { id: 'iphone:U1', name: 'Reneco · iPhone', items: [{ id: 'iphone-trust', title: 'Confiar neste computador', purpose: 'Deixa o agente instalar o app neste iPhone e abri-lo.', where: 'No iPhone', state: 'ok' }] },
        { id: 'android:S1', name: 'Pixel · Android', items: [{ id: 'android-debugging', title: 'Depuração USB', purpose: 'Deixa o agente instalar o app neste aparelho, tocar e digitar nele.', where: 'No celular', state: 'ok' }] }] }; }
      if (channel === 'agents.grant') throw new Error(JSON.stringify({ code: 'ARGUMENT_INVALID', prerequisites: [] }));
      return [];
    } };
  });
  try {
    await nav(page, 'Agentes').click();
    await expect(page.getByRole('region', { name: 'Acessos no computador e nos aparelhos' })).toBeVisible({ timeout: 10000 });
    expect(await page.locator('.agent-step h2').allTextContents(), 'passos na ordem').toEqual(['Conectar o Claude Code', 'Runner Copiloto opcional', 'Acessos no computador e nos aparelhos', 'O que o agente pode fazer no app']);
    expect(await page.locator('.access-group h3').allTextContents(), 'o que é do Mac fica sob o Mac, cada aparelho com o nome dele').toEqual(['Neste MacmacOS 26.1', 'RenecoiPhone', 'PixelAndroid']);
    const access = page.getByRole('region', { name: 'Acessos no computador e nos aparelhos' });
    await expect(access.locator('.access-item')).toHaveCount(4);
    await expect(access.locator('.access-item', { hasText: 'Gravação de Tela' })).toContainText('Falta liberar');
    await expect(access.locator('.access-item', { hasText: 'Depuração USB' })).toContainText('Liberado');
    await expect(page.getByText('Equipe de assinatura Apple')).toHaveCount(0);
    await expect(page.getByText('Nenhum celular conectado')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Abrir ajuste' })).toBeVisible();
    if (process.env.AGENTES_SHOT) await page.screenshot({ path: process.env.AGENTES_SHOT, fullPage: true });
    await page.getByRole('button', { name: 'Liberar' }).click();
    const item = access.locator('.access-item', { hasText: 'Ferramentas de desenvolvedor' });
    await expect(item.getByRole('alert')).toBeVisible();
    await page.evaluate(() => window.__failAccess());
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(access).toContainText('Não deu para conferir os acessos agora. O Runner tenta de novo sozinho.');
    await expect(page.getByText('Tudo pronto para o agente')).toHaveCount(0);

    await expect(page.getByText('Não conferido').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Não conectado', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Conectar' })).toHaveCount(0);
    await page.waitForTimeout(5200);
    expect(await page.evaluate(() => window.__calls['agents.status']), 'a segunda conferência só começa quando a primeira termina').toBe(2);
  } finally { await app.close(); await server.close(); }
});

test('Agentes: sem aparelho conectado e com o Mac pronto, o passo de acessos mostra o Mac liberado e "Nenhum celular conectado" com a orientação', async () => {
  const { app, server, page } = await launch(() => {
    window.runner = { on: () => () => {}, invoke: async channel => {
      if (channel === 'agents.status') return { agents: [{ agent: 'claude', state: 'connected' }] };
      if (channel === 'agents.activity') return { active: false, sessions: [] };
      if (channel === 'copiloto.status') return { available: true, state: 'installed' };
      if (channel === 'settings.get') return { agentMayAct: true };
      if (channel === 'agents.access') return { groups: [{ id: 'computer', name: 'Neste Mac · macOS 26.1', items: [{ id: 'developer-tools', title: 'Ferramentas de desenvolvedor', purpose: 'Sem isso, o Mac pede sua senha.', where: 'No Mac', state: 'ok' }] }] };
      return [];
    } };
  });
  try {
    await nav(page, 'Agentes').click();
    await expect(page.getByText('Tudo pronto para o agente')).toBeVisible();
    await expect(page.locator('.access-group h3')).toHaveText([/^Neste Mac/, 'Nenhum celular conectado']);
    await expect(page.getByText('Em uso', { exact: true })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});
