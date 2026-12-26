import { test, expect, _electron as electron } from '@playwright/test';
import { createServer } from '../../support/page/renderer.mjs';

test.use({ actionTimeout: 5000 });

const repository = { id: 'app', checkoutPath: '/work/app', defaultBranch: 'develop', manifest: { displayName: 'App', stages: { dsv: {} }, platforms: { web: {} }, variants: [] } };
const refs = { current: { name: 'feat/login', subject: 'ajusta o login', committedAt: new Date().toISOString(), unpushed: false, dirty: false }, branches: [], tags: [] };

async function open(handlers) {
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
  const page = await app.firstWindow();
  await page.addInitScript(({ repository, refs, handlers }) => {
    window.__calls = []; window.__listeners = [];
    window.__emit = message => { for (const listener of window.__listeners) listener(message); };
    window.runner = {
      on: listener => { window.__listeners.push(listener); return () => {}; },
      invoke: async (channel, payload) => {
        window.__calls.push({ channel, payload });
        if (channel === 'catalog.list') return [repository];
        if (channel === 'git.branches') return refs;
        if (channel === 'files.reveal') return {};
        if (channel === 'contract.read') return { repositoryId: 'app', file: '.mobile-runner.json', version: { branch: 'feat/login', sha: 'abc' }, folderBranch: 'feat/login', editable: true, present: false, contract: null, scripts: [] };
        if (channel === 'catalog.pipeline') return { pipeline: {}, detectedPort: null, contract: null };
        if (channel === 'update.check') {
          if (handlers.updateFails?.length) throw new Error(JSON.stringify({ code: handlers.updateFails.shift(), prerequisites: [] }));
          return handlers.updateCheck ?? { available: false, current: '1.0.0', latest: '1.0.0' };
        }
        if (channel === 'update.prepare') return {};
        if (channel === 'update.apply') return { status: 'started' };
        return [];
      },
    };
  }, { repository, refs, handlers });
  await page.goto(server.resolvedUrls.local[0]);
  return { app, page, server, calls: channel => page.evaluate(name => window.__calls.filter(call => call.channel === name).map(call => call.payload), channel) };
}

test('Mostrar na pasta: da página do projeto', async () => {
  const { app, page, server, calls } = await open({});
  try {
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await nav.getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir App' }).click();
    await page.getByRole('button', { name: 'Mostrar na pasta' }).first().click();
    await expect.poll(async () => await calls('files.reveal')).toEqual([{ path: '/work/app' }]);
  } finally { await app.close(); await server.close(); }
});

test('ao lado da versão: diz se é a mais recente, explica quando não deu para verificar e Verificar tenta de novo', async () => {
  const { app, page, server, calls } = await open({ updateFails: ['UPDATE_NETWORK_UNREACHABLE'] });
  try {
    const note = page.locator('.local-note');
    await expect(note).toContainText('não foi possível verificar');
    await expect(note).toHaveAttribute('title', /Não foi possível acessar a origem da atualização/);
    await note.getByRole('button', { name: 'Verificar' }).click();
    await expect(note).toContainText('mais recente');
    expect((await calls('update.check')).length).toBe(2);
  } finally { await app.close(); await server.close(); }
});

test('banner de atualização: Atualizar prepara, aplica sozinho quando fica pronto e confirma a versão', async () => {
  const { app, page, server, calls } = await open({ updateCheck: { available: true, current: '1.0.0', latest: '1.1.0', notes: '- Corrige o login\n- Logs mais claros' } });
  try {
    const banner = page.getByRole('status').filter({ hasText: 'Nova versão 1.1.0 disponível.' });
    await expect(banner).toBeVisible();
    await banner.getByText('O que mudou').click();
    await expect(banner.getByText('Corrige o login')).toBeVisible();
    await banner.getByRole('button', { name: 'Atualizar' }).click();
    await expect.poll(async () => await calls('update.prepare')).toEqual([{ version: '1.1.0' }]);
    await expect(page.getByRole('status').filter({ hasText: 'Preparando a versão 1.1.0' })).toBeVisible();
    await page.evaluate(() => window.__emit({ event: 'update.progress', payload: { step: 'ready' } }));
    await expect.poll(async () => (await calls('update.apply')).length).toBe(1);
    await expect(page.getByRole('status').filter({ hasText: 'Atualizando… o Runner vai reiniciar.' })).toBeVisible();
    await page.evaluate(() => window.__emit({ event: 'update.progress', payload: { step: 'applied', installedVersion: '1.1.0' } }));
    const done = page.getByRole('status').filter({ hasText: 'Atualizado para a versão 1.1.0.' });
    await expect(done).toBeVisible();
    // One icon only: the banner's own, not the generic notice icon beside it.
    expect(await done.evaluate(element => getComputedStyle(element, '::before').content)).toBe('none');
    await expect(done.locator('.update-icon svg')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Voltar/ })).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});

test('banner de atualização: O que mudou mostra só os itens das notas, sem a linha da versão nem os títulos', async () => {
  const notes = '## v1.1.0 — 2026-12-11\n\n### Novidades\n- Atualização sem espera\n\n### Correções\n- Logs abrem na hora\n';
  const { app, page, server } = await open({ updateCheck: { available: true, current: '1.0.0', latest: '1.1.0', notes } });
  try {
    const banner = page.getByRole('status').filter({ hasText: 'Nova versão 1.1.0 disponível.' });
    await banner.getByText('O que mudou').click();
    await expect(banner.getByRole('listitem')).toHaveText(['Atualização sem espera', 'Logs abrem na hora']);
  } finally { await app.close(); await server.close(); }
});

test('banner de atualização: troca que falha mostra a causa real, nunca um aviso de demora', async () => {
  const { app, page, server } = await open({ updateCheck: { available: true, current: '1.0.0', latest: '1.1.0', notes: '' } });
  try {
    await page.getByRole('status').filter({ hasText: 'Nova versão 1.1.0 disponível.' }).getByRole('button', { name: 'Atualizar' }).click();
    await page.evaluate(() => window.__emit({ event: 'update.progress', payload: { step: 'ready' } }));
    await expect(page.getByRole('status').filter({ hasText: 'Atualizando… o Runner vai reiniciar.' })).toBeVisible();
    await page.evaluate(() => window.__emit({ event: 'update.progress', payload: { step: 'failed', code: 'UPDATE_APPLY_FAILED' } }));
    const alert = page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Tentar de novo' }) });
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText('demorando mais que o esperado');
  } finally { await app.close(); await server.close(); }
});

test('banner de atualização: depois de trocar de versão não oferece voltar à anterior', async () => {
  const { app, page, server, calls } = await open({ updateCheck: { available: false, current: '1.1.0', latest: '1.1.0', previous: '1.0.0' } });
  try {
    await page.evaluate(() => localStorage.setItem('runner.version-seen', '1.0.0'));
    await page.reload();
    await expect(page.getByText(/Versão .* · mais recente/)).toBeVisible();
    await expect(page.getByText(/voltar à versão anterior/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Voltar/ })).toHaveCount(0);
    expect(await calls('update.rollback')).toEqual([]);
  } finally { await app.close(); await server.close(); }
});

test('banner de atualização: Fechar aviso tira o aviso sem preparar nada', async () => {
  const { app, page, server, calls } = await open({ updateCheck: { available: true, current: '1.0.0', latest: '1.1.0', notes: '' } });
  try {
    const banner = page.getByRole('status').filter({ hasText: 'Nova versão 1.1.0 disponível.' });
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Fechar aviso' }).click();
    await expect(banner).toBeHidden();
    expect(await calls('update.prepare')).toEqual([]);
  } finally { await app.close(); await server.close(); }
});
