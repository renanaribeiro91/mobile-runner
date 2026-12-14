import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

const coreSource = logFile => `import { appendFileSync } from 'node:fs';
const log = line => appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(line) + '\\n');
const repo = id => ({ id, checkoutPath:'/work/'+id, defaultBranch:'main', manifest:{ displayName:id, stages:{dev:{}}, platforms:{web:{}}, variants:[] } });
let freed = false;
process.parentPort.on('message', ({data: {id, channel, payload}}) => {
  let result;
  if (channel === 'catalog.list') result = [repo('fixture'), repo('provider')];
  else if (channel === 'session.plan') {
    log({ plan: payload.repositoryId });
    result = payload.repositoryId === 'provider' || freed ? {status:'READY', items:[], planDigest:'a'.repeat(64), commitSha:'b'.repeat(40)}
      : {status:'BLOCKED', planDigest:null, items:[
        {id:'port', status:'blocked', code:'PORT_IN_USE', message:'A porta 4200 está em uso por node.', action:{kind:'stop-port-owner', port:4200, pid:4242, label:'Encerrar processo'}},
        {id:'provider', status:'blocked', code:'REQUIRES_PRODUCER_STOPPED', message:'Falta o provider.', action:{kind:'start-project', repositoryId:'provider', label:'Iniciar provider'}},
        ...(process.env.MR_VARS ? [{id:'config', status:'blocked', code:'CONFIG_MISSING', message:'Falta o valor de API_KEY.', action:{kind:'open-variables', repositoryId:'fixture', environment:'dev', key:'API_KEY', label:'Informar valor'}}] : [])]};
  } else if (channel === 'session.start') result = {id:'d34db33f-0000-4000-8000-000000000000', state:'STARTING'};
  else if (channel === 'git.branches') result = {current:{name:'main', subject:'ajusta', committedAt:new Date().toISOString(), unpushed:false, dirty:false}, branches:[], tags:[]};
  else if (channel === 'contract.read') result = {repositoryId:payload.repositoryId, file:'.mobile-runner.json', version:{branch:'main', sha:'a'}, folderBranch:'main', editable:true, present:false, contract:null, scripts:[]};
  else if (channel === 'process.stopPortOwner') { log({ stop: payload }); freed = true; result = payload; }
  else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
  process.parentPort.postMessage({id, ok:true, result});
});`;

test('item do plano mostra a ação, confirma antes de encerrar e verifica de novo', async () => {
  test.setTimeout(60_000);
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-plan-actions-')));
  const entry = path.join(directory, 'core.mjs'); const logFile = path.join(directory, 'calls.log');
  await writeFile(entry, coreSource(logFile)); await writeFile(logFile, '');
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: entry, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    await section.locator('.start-bar button').click();
    const stop = section.getByRole('button', { name: 'Encerrar processo', exact: true });
    await expect(stop).toBeVisible();
    await stop.click();
    const dialog = page.getByRole('dialog', { name: 'Encerrar processo?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Encerrar processo' }).click();
    const calls = async () => (await readFile(logFile, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    await expect.poll(async () => (await calls()).filter(call => call.plan).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    expect((await calls()).filter(call => call.stop)).toEqual([{ stop: { port: 4200, pid: 4242 } }]);
  } finally {
    await app?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
  }
});

test('Iniciar outro projeto leva a Nova sessão com aquele projeto escolhido', async () => {
  test.setTimeout(60_000);
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-plan-actions-')));
  const entry = path.join(directory, 'core.mjs'); const logFile = path.join(directory, 'calls.log');
  await writeFile(entry, coreSource(logFile)); await writeFile(logFile, '');
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory, MR_CORE_ENTRY: entry, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    await section.locator('.start-bar button').click();
    await section.getByRole('button', { name: 'Iniciar provider', exact: true }).click();
    await expect(section.getByLabel('Projeto', { exact: true })).toHaveValue('provider');
  } finally {
    await app?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
  }
});

test('Informar valor, na verificação da Nova sessão, leva às Variáveis do projeto', async () => {
  test.setTimeout(60_000);
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-plan-actions-')));
  const entry = path.join(directory, 'core.mjs'); const logFile = path.join(directory, 'calls.log');
  await writeFile(entry, coreSource(logFile)); await writeFile(logFile, '');
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_VARS: '1', MR_DATA_DIR: directory, MR_CORE_ENTRY: entry, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    await section.locator('.start-bar button').click();
    await section.getByRole('button', { name: 'Informar valor', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Variáveis', exact: true })).toHaveAttribute('aria-selected', 'true');
  } finally {
    await app?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
  }
});
