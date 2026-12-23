import { test, expect, _electron as electron } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createProjectRepo } from './project-fixture.mjs';

test('Telas conhecidas: aviso nasce desligado, liga, é recusado quando grava, apaga, e a mudança do agente aparece na hora', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-known-ui-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: root } });
  try {
    const page = await app.firstWindow();
    const folder = await createProjectRepo(path.join(root, 'loja-app'), { name: 'loja-app' });
    const { id } = await page.evaluate(target => window.runner.invoke('catalog.add', { path: target }), folder);
    await page.reload();
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir loja-app' }).click();
    await page.getByRole('tab', { name: 'Telas conhecidas' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Telas conhecidas' });
    await expect(panel.getByText('Nenhum caminho salvo.')).toBeVisible();

    const add = async (see, tap) => { await panel.getByLabel('Texto do aviso').fill(see); await panel.getByLabel('Botão que fecha').fill(tap); await panel.getByRole('button', { name: 'Adicionar aviso' }).click(); };
    await add('Avalie o app', 'Confirmar');
    await expect(panel.getByRole('alert')).toContainText('grava, apaga, compra ou aceita');
    await add('Novidades da versão', 'Agora não');
    const toggle = panel.getByRole('switch', { name: 'Fechar sozinho: Novidades da versão' });
    await expect(toggle).not.toBeChecked();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toBeChecked();
    expect((await new AxeBuilder({ page }).setLegacyMode().analyze()).violations.filter(item => ['serious', 'critical'].includes(item.impact))).toEqual([]);

    await page.evaluate(repositoryId => window.runner.invoke('screens.change', { repositoryId, op: 'notice_add', see: 'Avalie o app', tap: 'Depois' }), id);
    await expect(panel.getByText('Avalie o app')).toBeVisible();
    await panel.getByRole('button', { name: 'Apagar o aviso Avalie o app' }).click();
    await expect(panel.getByText('Avalie o app')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Como funciona' }).click();
    await expect(page.getByRole('heading', { name: 'Telas conhecidas', level: 1 }).or(page.getByRole('heading', { name: 'Telas conhecidas', level: 2 })).first()).toBeVisible();
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});
