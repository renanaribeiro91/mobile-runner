import { test, expect, _electron as electron } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectRepo } from '../../support/projects/project-fixture.mjs';

const sections = ['Visão geral', 'Configuração', 'Variáveis'];

test('cada projeto tem a sua página; o ambiente se escolhe dentro das seções; Ajustes não cita projeto', async () => {
  test.setTimeout(120_000);
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-projects-ui-')));
  let app;
  try {
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: root } });
    const page = await app.firstWindow();
    const ids = {};
    for (const name of ['alfa-app', 'beta-app']) {
      const added = await page.evaluate(folder => window.runner.invoke('catalog.add', { path: folder }), await createProjectRepo(path.join(root, name), { name }));
      ids[name] = added.id;
    }
    await page.reload();
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ajustes', level: 1 })).toBeVisible();
    await expect(page.locator('#project-requirements-title')).toBeHidden();

    await nav.getByRole('button', { name: 'Projetos', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Abrir alfa-app' })).toBeVisible();
    await page.getByRole('button', { name: 'Abrir beta-app' }).click();
    await expect(page.getByRole('heading', { name: 'beta-app', level: 2 })).toBeVisible();
    for (const name of sections) await expect(page.getByRole('tab', { name })).toBeVisible();
    await expect(page.locator('#project-requirements-title')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Sessões' })).toHaveCount(0);

    await page.getByRole('tab', { name: 'Configuração' }).click();
    const config = page.getByRole('tabpanel', { name: 'Configuração' });
    await expect(config.getByLabel('Arquivo .mobile-runner.json')).toHaveValue(/"schemaVersion": 3/);
    await expect(config.getByRole('button', { name: /Criar configuração|Salvar no projeto/ })).toBeVisible();
    await expect(page.getByText('Arquivo .env')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).setLegacyMode().analyze()).violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);

    await page.getByRole('tab', { name: 'Visão geral' }).click();
    const chosen = page.getByRole('tab', { name: 'Visão geral' }), line = () => chosen.evaluate(tab => getComputedStyle(tab).borderBottomColor);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    const marked = await line();
    await chosen.hover();
    await page.waitForTimeout(400);
    expect(await line(), 'a aba aberta continua marcada com o mouse em cima').toBe(marked);
    await page.locator('#main-content').getByRole('button', { name: 'Nova sessão', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Nova sessão', level: 1 })).toBeVisible();
    await expect(page.locator('#new-session-repository')).toHaveValue(ids['beta-app']);

    await nav.getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Todos os projetos' }).click();
    await expect(page.getByRole('button', { name: 'Abrir alfa-app' })).toBeVisible();
  } finally {
    await app?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
