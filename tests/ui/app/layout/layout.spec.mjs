import { test, expect, _electron as electron } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../../../../src/shared/files/paths/paths.mjs';
import { createProjectRepo } from '../../support/projects/project-fixture.mjs';
import { pickFolder } from '../../support/projects/folder-picker.mjs';

test('quatro telas reais: cadastro inicial, teclado, contraste e layout sem overflow com zoom', async () => {
  const evidence = path.join(dataDir, 'evidence', 'layout');
  await mkdir(evidence, { recursive: true, mode: 0o700 });
  const root = await realpath(await mkdtemp(path.join(evidence, 'core-')));
  let app;
  try {
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: root } });
    const page = await app.firstWindow();
    await expect(page.getByRole('region', { name: 'Nova sessão' }).getByLabel('Projeto', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Adicionar projeto', exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos' }).click();
    await expect(page.getByRole('heading', { name: 'Projetos', level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    await page.locator('.skip-link').focus();
    await expect(page.locator('.skip-link')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
    const screens = [
      ['Ajustes', 'doctor'], ['Projetos', 'repositories'],
      ['Nova sessão', 'new-session'], ['Sessões', 'sessions'],
    ];
    for (const zoom of [1, 2]) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await app.evaluate(({ BrowserWindow }, factor) => {
        BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(factor);
      }, zoom);
      for (const [label, name] of screens) {
        await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: label, exact: true }).click();
        await expect(page.getByRole('heading', { name: label, level: 1 })).toBeVisible();
        expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        // Electron cannot create Playwright's auxiliary browser tab; run the same rules in its existing window.
        const result = await new AxeBuilder({ page }).setLegacyMode().analyze();
        expect(result.violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);
        await page.screenshot({ path: path.join(evidence, `${name}-${zoom}x.png`) });
      }
    }
  } finally {
    await app?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('projeto cadastrado aparece em Nova sessão ao voltar de Repositórios', async () => {
  test.setTimeout(90_000);
  const evidence = path.join(dataDir, 'evidence');
  await mkdir(evidence, { recursive: true, mode: 0o700 });
  const root = await realpath(await mkdtemp(path.join(evidence, 'catalog-')));
  let app;
  try {
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: root } });
    const page = await app.firstWindow();
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });
    await expect(page.getByText('Nenhum projeto ainda')).toBeVisible();
    await nav.getByRole('button', { name: 'Projetos' }).click();
    const directory = await createProjectRepo(path.join(root, 'example-project'), { name: 'example-project' });
    await pickFolder(app, directory);
    await page.getByRole('button', { name: 'Adicionar projeto', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'example-project', level: 2 })).toBeVisible({ timeout: 75_000 });
    await nav.getByRole('button', { name: 'Nova sessão' }).click();
    await expect(page.getByLabel('Projeto', { exact: true })).toContainText('example-project');
    await expect(page.getByLabel('Projeto', { exact: true })).toContainText('example-project');
  } finally {
    await app?.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
