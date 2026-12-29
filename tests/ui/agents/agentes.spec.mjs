import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const SHOTS = process.env.SHOTS_DIR;
const nav = (page, name) => page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name, exact: true });
const SKILLS = ['Agente Runner Copiloto', 'Operar o app', 'Investigar um defeito', 'Validar um fluxo', 'Depurar por dentro', 'Corrigir o código', 'Cumprir uma spec', 'Montar as evidências'];

const mac = state => ({ id: 'computer', name: 'Neste Mac · macOS 26.1', items: [{ id: 'developer-tools', title: 'Ferramentas de desenvolvedor', purpose: 'Sem isso, o Mac pede sua senha toda vez que o Runner abre o controle do iPhone ou do Simulador.', where: 'No Mac', state, ...(state === 'missing' ? { action: 'Liberar' } : {}) }] });
const iphone = (trust, mode = 'ok', automation = 'unknown') => ({ id: 'iphone:U1', name: 'Reneco · iPhone', items: [
  { id: 'iphone-trust', title: 'Confiar neste computador', purpose: 'Deixa o agente instalar o app neste iPhone e abri-lo.', where: 'No iPhone', state: trust, ...(trust === 'missing' ? { detail: 'O iPhone ainda não confia neste computador.', steps: ['Desbloqueie o iPhone com o cabo ligado ao Mac.', 'No aviso, toque em Confiar e digite o código.'] } : {}) },
  { id: 'iphone-developer-mode', title: 'Modo Desenvolvedor', purpose: 'Deixa o agente instalar o app neste iPhone e abri-lo.', where: 'No iPhone', state: mode },
  { id: 'iphone-ui-automation', title: 'Automação de Interface', purpose: 'Evita que o iPhone peça o código dele toda vez que o agente toca e digita no app.', where: 'No iPhone', state: automation, ...(automation === 'unknown' ? { detail: 'O iPhone só informa isso quando o controle do aparelho abre.' } : {}) }] });

async function launch(initial) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.addInitScript(first => {
    window.__state = first;
    window.__calls = [];
    const listeners = new Set();
    window.__emit = (event, payload) => { for (const listener of listeners) listener({ event, payload }); };
    const fail = code => { throw new Error(JSON.stringify({ code, prerequisites: [] })); };
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    window.runner = { on: listener => { listeners.add(listener); return () => listeners.delete(listener); }, invoke: async (channel, payload) => {
      window.__calls.push({ channel, payload });
      const state = window.__state;
      if (channel === 'agents.status') return { agents: state.agents };
      if (channel === 'copiloto.status') return state.copiloto;
      if (channel === 'agents.access') { if (state.accessFails) fail('RUNNER_IO_FAILURE'); return { groups: state.groups }; }
      if (channel === 'agents.activity') return state.activity ?? { active: false, sessions: [] };
      if (channel === 'settings.get') return { agentMayAct: state.mayAct ?? true };
      if (channel === 'settings.set') { if (state.settingFails) fail('RUNNER_IO_FAILURE'); state.mayAct = payload.agentMayAct; return {}; }
      if (channel === 'agents.connect') { await wait(state.delay ?? 0); if (state.connectFails) fail('RUNNER_IO_FAILURE'); state.agents = [{ agent: 'claude', state: 'connected' }]; return state.agents[0]; }
      if (channel === 'agents.disconnect') { await wait(state.delay ?? 0); state.agents = [{ agent: 'claude', state: 'not-connected' }]; return state.agents[0]; }
      if (channel === 'copiloto.install') { await wait(state.delay ?? 0); state.copiloto = { available: true, state: 'installed' }; return state.copiloto; }
      if (channel === 'copiloto.remove') { await wait(state.delay ?? 0); state.copiloto = { available: true, state: 'not-installed' }; return state.copiloto; }
      if (channel === 'agents.grant') fail('ARGUMENT_INVALID');
      return [];
    } };
  }, initial);
  await page.goto(server.resolvedUrls.local[0]);
  await nav(page, 'Agentes').click();
  return { app, server, page, set: change => page.evaluate(change => Object.assign(window.__state, change), change), calls: channel => page.evaluate(channel => window.__calls.filter(call => call.channel === channel), channel) };
}

const base = (extra = {}) => ({ agents: [{ agent: 'claude', state: 'not-connected' }], copiloto: { available: true, state: 'not-installed' }, groups: [mac('missing'), iphone('missing', 'ok', 'unknown')], controlAll: false, ...extra });
const step = (page, name) => page.getByRole('region', { name, exact: true });
const columns = async (page, name) => step(page, name).locator('.agent-head').evaluate(head => [...head.children].map(node => { const box = node.getBoundingClientRect(); return [Math.round(box.x), Math.round(box.width)]; }));
async function shoot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test('primeira vez: os quatro passos ficam à vista, Conectar liga o passo no lugar, Instalar e Remover mantêm a lista, e duplo clique dispara uma vez', async () => {
  test.setTimeout(60000);
  const { app, server, page, calls } = await launch(base({ delay: 400 }));
  try {
    await expect(page.getByText('Faltam 3 itens')).toBeVisible();
    await expect(page.locator('.agent-summary')).toContainText('Conectar o Claude Code');
    await expect(page.locator('.agent-step h2')).toHaveText(['Conectar o Claude Code', 'Runner Copiloto opcional', 'Acessos no computador e nos aparelhos', 'O que o agente pode fazer no app']);
    await expect(page.locator('.agent-skill')).toHaveText(SKILLS.map(title => new RegExp(`^${title}`)));
    await expect(step(page, 'Runner Copiloto').getByText('Não instalado')).toBeVisible();
    const before = await columns(page, 'Conectar o Claude Code');
    await shoot(page, 'agentes-primeira-vez');

    const connect = page.getByRole('button', { name: 'Conectar', exact: true });
    await connect.dblclick();
    await expect(page.getByRole('button', { name: 'Conectando…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Desconectar' })).toBeVisible();
    expect(await calls('agents.connect')).toHaveLength(1);
    expect(await columns(page, 'Conectar o Claude Code'), 'as colunas do passo não se mexem').toEqual(before);
    await expect(step(page, 'Conectar o Claude Code').locator('.agent-num')).toHaveText('✓');
    await expect(page.getByText('Faltam 2 itens')).toBeVisible();

    const list = await page.locator('.agent-skills').boundingBox();
    await page.getByRole('button', { name: 'Instalar' }).dblclick();
    await expect(page.getByRole('button', { name: 'Remover' })).toBeVisible();
    expect(await calls('copiloto.install')).toHaveLength(1);
    await expect(page.locator('.agent-skill')).toHaveCount(8);
    expect(await page.locator('.agent-skills').boundingBox()).toEqual(list);
    await expect(step(page, 'Runner Copiloto').getByText('Instalado')).toBeVisible();
    await page.getByRole('button', { name: 'Remover' }).click();
    await expect(page.getByRole('button', { name: 'Instalar' })).toBeVisible();
    await expect(page.locator('.agent-skill')).toHaveCount(8);
  } finally { await app.close(); await server.close(); }
});

test('Desatualizado, não instalado e conexão que falha: ação certa na coluna fixa, erro em linha sem o layout pular', async () => {
  test.setTimeout(60000);
  const { app, server, page, set } = await launch(base({ agents: [{ agent: 'claude', state: 'outdated' }], connectFails: true }));
  try {
    const update = page.getByRole('button', { name: 'Atualizar conexão' });
    await expect(update).toBeVisible();
    await expect(step(page, 'Conectar o Claude Code').getByText('Desatualizado')).toBeVisible();
    const before = await columns(page, 'Conectar o Claude Code');
    const top = await step(page, 'Acessos no computador e nos aparelhos').boundingBox();
    await update.click();
    const alert = step(page, 'Conectar o Claude Code').getByRole('alert');
    await expect(alert).toBeVisible();
    await expect(step(page, 'Conectar o Claude Code').getByText('Desatualizado')).toBeVisible();
    await expect(update).toBeEnabled();
    expect(await columns(page, 'Conectar o Claude Code')).toEqual(before);
    expect((await step(page, 'Acessos no computador e nos aparelhos').boundingBox()).x).toBe(top.x);

    await set({ agents: [{ agent: 'claude', state: 'not-installed', installUrl: 'https://claude.ai/code' }] });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByRole('link', { name: 'Ver como instalar' })).toBeVisible({ timeout: 8000 });
    await expect(step(page, 'Runner Copiloto').getByText('Indisponível')).toBeVisible();
    await expect(step(page, 'Runner Copiloto').getByRole('button')).toHaveCount(0);
    await expect(step(page, 'Runner Copiloto')).toContainText('Precisa do Claude Code instalado.');
    await expect(page.locator('.agent-skill')).toHaveCount(8);
  } finally { await app.close(); await server.close(); }
});

test('acessos: tudo sempre à vista, o item que falta traz Como liberar e vira Liberado no lugar, nenhum aparelho tem orientação', async () => {
  test.skip(process.platform !== 'darwin', 'só no macOS: a tela oferece o iPhone');
  test.setTimeout(60000);
  const { app, server, page, set } = await launch(base({ agents: [{ agent: 'claude', state: 'connected' }] }));
  try {
    const access = step(page, 'Acessos no computador e nos aparelhos');
    await expect(access.locator('.access-item')).toHaveCount(4);
    await expect(access.locator('h3')).toHaveText([/^Neste Mac/, /^Reneco/]);
    const trust = access.locator('.access-item', { hasText: 'Confiar neste computador' });
    await expect(trust).toContainText('Falta liberar');
    await expect(trust.locator('.access-how')).toContainText('Como liberar');
    await expect(trust.locator('.access-how li')).toHaveCount(2);
    await expect(access.locator('.access-item', { hasText: 'Automação de Interface' })).toContainText('Não conferido');
    await expect(access.locator('.access-item', { hasText: 'Modo Desenvolvedor' })).toContainText('Liberado');
    await expect(page.locator('.agent-summary')).toContainText('Faltam 2 itens');
    await expect(page.locator('.agent-summary')).toContainText('Ferramentas de desenvolvedor · no Mac; Confiar neste computador · no iPhone Reneco');
    await expect(access.getByRole('button', { name: 'Liberar' })).toBeVisible();
    await expect(access).toContainText('2 faltam');
    const columnsBefore = await access.locator('.access-item .agent-badge').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().x)));
    await shoot(page, 'agentes-falta-acesso');

    await set({ groups: [mac('ok'), iphone('ok', 'ok', 'ok')] });
    await page.evaluate(() => window.__emit('agents.access', { groups: window.__state.groups }));
    await expect(access.locator('.access-item .badge')).toHaveText(['Liberado', 'Liberado', 'Liberado', 'Liberado']);
    await expect(access.locator('.access-item')).toHaveCount(4);
    await expect(access.locator('.access-how')).toHaveCount(0);
    expect(await access.locator('.access-item .agent-badge').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().x)))).toEqual(columnsBefore);
    await expect(page.locator('.agent-summary')).toContainText('Tudo pronto para o agente');
    await expect(access).toContainText('Tudo liberado');
    await shoot(page, 'agentes-tudo-pronto');

    await set({ groups: [mac('ok')] });
    await page.evaluate(() => window.__emit('agents.access', { groups: window.__state.groups }));
    await expect(access.locator('h3')).toHaveText([/^Neste Mac/, 'Nenhum celular conectado']);
    await expect(access).toContainText('Ligue um iPhone ou um Android por cabo');
  } finally { await app.close(); await server.close(); }
});

test('Liberar que falha fica no item e o estado anterior continua visível; a chave geral aplica na hora e volta atrás com aviso se falhar', async () => {
  test.skip(process.platform !== 'darwin', 'só no macOS: a tela oferece o iPhone');
  test.setTimeout(60000);
  const { app, server, page, set, calls } = await launch(base({ agents: [{ agent: 'claude', state: 'connected' }] }));
  try {
    const item = step(page, 'Acessos no computador e nos aparelhos').locator('.access-item', { hasText: 'Ferramentas de desenvolvedor' });
    await item.getByRole('button', { name: 'Liberar' }).click();
    await expect(item.getByRole('alert')).toBeVisible();
    await expect(item).toContainText('Falta liberar');

    const control = step(page, 'O que o agente pode fazer no app');
    const all = control.getByRole('switch', { name: 'Agente pode tocar e digitar' });
    await expect(control.locator('.agent-head .badge', { hasText: /^Permitido$/ })).toBeVisible();
    await expect(control.locator('.agent-facts li')).toHaveText([/^Permitido/, /^Só leitura/]);
    await all.uncheck();
    await expect(control.locator('.agent-head .badge', { hasText: /^Só leitura$/ })).toBeVisible();
    expect((await calls('settings.set')).map(call => call.payload)).toEqual([{ agentMayAct: false }]);
    await set({ settingFails: true });
    await all.click();
    await expect(control.getByRole('alert')).toBeVisible();
    await expect(all).not.toBeChecked();
    await expect(control.locator('.agent-head .badge', { hasText: /^Só leitura$/ })).toBeVisible();
    await expect(control.locator('.agent-platforms li')).toHaveText([/^Navegador/, /^Android/, /^iPhone e Simulador/]);
    await expect(control.locator('.agent-platforms')).toContainText('Ele só abre com esta permissão ligada');
  } finally { await app.close(); await server.close(); }
});

test('"Em uso" chega empurrado, sem consultar a atividade de novo; selo, ação e passos ficam nas mesmas colunas', async () => {
  test.setTimeout(60000);
  const { app, server, page, calls } = await launch(base({ agents: [{ agent: 'claude', state: 'connected' }] }));
  try {
    const first = step(page, 'Conectar o Claude Code');
    await expect(first.getByText('Conectado', { exact: true })).toBeVisible();
    const before = await columns(page, 'Conectar o Claude Code');
    await page.evaluate(() => window.__emit('agents.activity', { active: true, sessions: [] }));
    const live = first.getByRole('status');
    await expect(live).toHaveText('Em uso');
    expect(await columns(page, 'Conectar o Claude Code')).toEqual(before);
    await shoot(page, 'agentes-agente-usando');
    await page.evaluate(() => window.__emit('agents.activity', { active: false, sessions: [] }));
    await expect(live).toHaveCount(0);
    await expect(first.getByText('Conectado', { exact: true })).toBeVisible();
    await page.waitForTimeout(4000);
    expect(await calls('agents.activity'), 'uma leitura inicial e nenhuma por tempo').toHaveLength(1);

    const widths = await page.locator('.agent-step').evaluateAll(steps => steps.map(node => [...node.querySelectorAll(':scope > .agent-head > .agent-badge, :scope > .agent-head > .agent-action')].map(cell => Math.round(cell.getBoundingClientRect().width))));
    for (const [badge, action] of widths) { expect(badge).toBe(172); expect(action).toBe(148); }
  } finally { await app.close(); await server.close(); }
});

test('o resumo bate com a contagem real e cita o que falta: 1 item, 2 itens, passo 1 mais acessos', async () => {
  const { app, server, page, set } = await launch(base({ agents: [{ agent: 'claude', state: 'connected' }], groups: [mac('ok'), iphone('missing', 'ok', 'ok')] }));
  try {
    const summary = page.locator('.agent-summary');
    await expect(summary).toContainText('Falta 1 item');
    await expect(summary).toContainText('Confiar neste computador · no iPhone Reneco');
    await set({ groups: [mac('missing'), iphone('missing', 'ok', 'ok')] });
    await page.evaluate(() => window.__emit('agents.access', { groups: window.__state.groups }));
    await expect(summary).toContainText('Faltam 2 itens');
    await expect(summary).toContainText('Ferramentas de desenvolvedor · no Mac; Confiar neste computador · no iPhone Reneco');
    await expect(step(page, 'Acessos no computador e nos aparelhos')).toContainText('2 faltam');
    await set({ agents: [{ agent: 'claude', state: 'not-connected' }] });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(summary).toContainText('Faltam 3 itens', { timeout: 8000 });
    await expect(summary).toContainText('Conectar o Claude Code; Ferramentas de desenvolvedor · no Mac e mais 1');
  } finally { await app.close(); await server.close(); }
});

test('leitura dos acessos que falha nunca vira "Tudo pronto" nem "Nenhum celular": diz que não conferiu e tenta de novo sozinha', async () => {
  test.setTimeout(60000);
  const { app, server, page, set } = await launch(base({ agents: [{ agent: 'claude', state: 'connected' }], groups: [mac('ok'), iphone('ok', 'ok', 'ok')], accessFails: true }));
  try {
    const summary = page.locator('.agent-summary');
    const access = step(page, 'Acessos no computador e nos aparelhos');
    await expect(access).toContainText('Não conferido');
    await expect(access).toContainText('Não deu para conferir os acessos agora. O Runner tenta de novo sozinho.');
    await expect(summary).toContainText('Acessos não conferidos');
    await expect(page.getByText('Tudo pronto para o agente')).toHaveCount(0);
    await expect(page.getByText('Nenhum celular conectado')).toHaveCount(0);
    await set({ accessFails: false });
    await expect(summary).toContainText('Tudo pronto para o agente', { timeout: 10000 });
    await expect(access.locator('.access-item')).toHaveCount(4);
  } finally { await app.close(); await server.close(); }
});

test('todo selo da aba tem no máximo duas palavras e nunca quebra a linha, em 1280 e em 360 px', async () => {
  const { app, server, page } = await launch(base({ agents: [{ agent: 'claude', state: 'not-installed' }], copiloto: { available: true, state: 'unknown' }, groups: [mac('missing'), iphone('missing', 'ok', 'unknown')], activity: { active: true, sessions: [] } }));
  try {
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(200);
      const badges = await page.locator('.badge').evaluateAll(nodes => nodes.map(node => ({ text: node.textContent.trim(), lines: Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight)), overflow: node.scrollWidth > node.clientWidth + 1 })));
      for (const badge of badges) { expect(badge.text.split(' ').length, badge.text).toBeLessThanOrEqual(2); expect(badge.lines, badge.text).toBe(1); expect(badge.overflow, badge.text).toBe(false); }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  } finally { await app.close(); await server.close(); }
});

test('abaixo de 720 px o passo vira uma coluna sem rolagem horizontal', async () => {
  const { app, server, page } = await launch(base());
  try {
    await page.setViewportSize({ width: 700, height: 1000 });
    await expect(page.locator('.agent-step').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shoot(page, 'agentes-estreito');
  } finally { await app.close(); await server.close(); }
});
