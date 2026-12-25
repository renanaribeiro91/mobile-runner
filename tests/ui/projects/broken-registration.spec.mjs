import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('cadastro com problema aparece em Projetos com a orientação e pode ser removido', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-broken-registration-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `let removed = false;
  process.parentPort.on('message', ({data: {id, channel, payload}}) => {
    let result;
    if (channel === 'catalog.list') result = removed ? [] : [{ id:'local.stale-000000000000', checkoutPath:'/work/stale-app', problem:'REGISTRATION_INVALID' }];
    else if (channel === 'catalog.remove') { removed = payload.id === 'local.stale-000000000000'; result = { id: payload.id, removed }; }
    else if (channel === 'doctor.run') result = { prerequisites: [] };
    else if (channel === 'session.list') result = [];
    else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
    process.parentPort.postMessage({id, ok:true, result});
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    const list = page.getByRole('list', { name: 'Projetos cadastrados' });
    await expect(list.getByText('stale-app')).toBeVisible();
    await expect(list.getByText('O cadastro deste projeto está inválido. Remova o projeto da lista e cadastre de novo.')).toBeVisible();
    await expect(list.getByRole('button', { name: 'Escolher a nova pasta' })).toBeVisible();
    await list.getByRole('button', { name: 'Remover stale-app' }).click();
    await page.getByRole('button', { name: 'Remover projeto', exact: true }).click();
    await expect(page.getByText('Projeto removido.')).toBeVisible();
    await expect(page.locator('.page:not([hidden])').getByText('Nenhum projeto ainda')).toBeVisible();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
