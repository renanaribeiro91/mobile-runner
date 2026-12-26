import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('a sessão iniciada aparece na hora em Sessões', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-start-visible-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `const session = { id:'d34db33f-0000-4000-8000-000000000000', state:'STARTING', repositoryId:'fixture', stage:'dsv', platform:'web', createdAt: new Date().toISOString() };
  let started = false;
  process.parentPort.on('message', ({data: {id, channel}}) => {
    let result;
    if (channel === 'catalog.list') result = [{ id:'fixture', defaultBranch:'main', manifest:{ displayName:'Fixture', stages:{dsv:{}}, platforms:{web:{}}, variants:[] } }];
    else if (channel === 'session.plan') result = {status:'READY', items:[], planDigest:'a'.repeat(64), commitSha:'b'.repeat(40)};
    else if (channel === 'session.start') { started = true; result = {id:'d34db33f-0000-4000-8000-000000000000', state:'STARTING'};
      setTimeout(() => process.parentPort.postMessage({ event: 'session.changed', payload: session }), 0); }
    else if (channel === 'session.list') result = started ? [session] : [];
    else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
    process.parentPort.postMessage({id, ok:true, result});
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    await section.locator('.start-bar button').click();
    await expect(page.getByRole('heading', { name: 'Sessões', exact: true, level: 1 })).toBeVisible();
    const list = page.getByRole('region', { name: 'Sessões' });
    // A sessão iniciada abre na hora: o seletor da barra a mostra com o estado.
    await expect(list.getByLabel('Sessão', { exact: true }).locator('option').first()).toHaveText(/Fixture · .*Iniciando/, { timeout: 5000 });
    await expect(list.getByTestId('session-space')).toBeVisible();
    await expect(list.getByText('Nenhuma sessão ainda')).toHaveCount(0);
    // The session is still starting: closing asks the person, and here the answer is to close and stop.
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
  } finally { await app.close(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

test('o requisito de Node da Nova sessão instala ali mesmo, sem ir para Ajustes', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-node-inline-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `import { existsSync, writeFileSync } from 'node:fs';
  process.parentPort.on('message', ({data: {id, channel, payload}}) => {
    let result;
    if (channel === 'catalog.list') result = [{ id:'fixture', defaultBranch:'main', manifest:{ displayName:'Fixture', stages:{dsv:{}}, platforms:{web:{}}, variants:[] } }];
    else if (channel === 'session.plan') result = {status:'BLOCKED', planDigest:'a'.repeat(64), commitSha:'b'.repeat(40), items:[{ id:'node', status:'blocked', code:'NODE_RUNTIME_MISSING', version:'24', message:'Node: o projeto usa Node 24, que não está instalado. Instale em Ajustes.' }]};
    else if (channel === 'doctor.run') result = { prerequisites: [] };
    else if (channel === 'prerequisites.catalog') result = { prerequisites: [{ code: 'NODE_REQUIRED', title: 'Node.js', instructions: [], installId: 'node' }] };
    else if (channel === 'doctor.install') { if (payload.action !== 'cancel') writeFileSync(${JSON.stringify(path.join(directory, 'install-payload.json'))}, JSON.stringify(payload)); result = { id: 'node', version: payload.version, status: payload.action === 'cancel' ? 'cancelling' : 'started' };
      if (payload.action === 'cancel') { const release = setInterval(() => { if (existsSync(${JSON.stringify(path.join(directory, 'release-cancel'))})) { clearInterval(release);
        process.parentPort.postMessage({ event: 'doctor.install', payload: { id: 'node', status: 'cancelled' } }); } }, 20); } }
    else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
    process.parentPort.postMessage({id, ok:true, result});
  });`);
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: core } });
  try {
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    await section.locator('.start-bar button').click();
    await section.getByRole('button', { name: 'Instalar Node 24' }).click();
    await expect(section.getByRole('status').filter({ hasText: 'Instalando' })).toBeVisible();
    expect(JSON.parse(await readFile(path.join(directory, 'install-payload.json'), 'utf8'))).toEqual({ id: 'node', version: '24' });
    await expect(page.getByRole('heading', { name: 'Nova sessão', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ajustes', level: 1 })).toBeHidden();
    await section.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(section.getByRole('status').filter({ hasText: 'Cancelando' })).toBeVisible();
    await writeFile(path.join(directory, 'release-cancel'), '');
    await expect(section.getByRole('status').filter({ hasText: 'Cancelando' })).toBeHidden();
  } finally { await app.close(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
