import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';
import { createProjectRepo } from '../../support/projects/project-fixture.mjs';

// A Node the project declares but the machine lacks is no longer a pendência (the Runner installs it when the session starts): the pendência here is a script the project does not have.
test('preflight real mostra pendências sem inventar digest de início', async () => {
  test.setTimeout(90_000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-preflight-')));
  const repo = await createProjectRepo(path.join(dataDir, 'repo'), { contract: { schemaVersion: 3, environments: { dsv: { name: 'Desenvolvimento', web: { scripts: ['inexistente'] } } } } });
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir,
      NPM_CONFIG_USERCONFIG: path.join(dataDir, 'missing-npmrc'), VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    const { id } = await page.evaluate(path => window.runner.invoke('catalog.add', { path }), repo);
    await page.reload();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await expect(section.getByLabel('Projeto', { exact: true })).toBeEnabled();
    await section.getByLabel('Projeto', { exact: true }).selectOption(id);
    await section.locator('.start-bar button').click();
    await expect(section.locator('.summary')).toContainText(/Falta|Faltam/, { timeout: 30000 });
    expect(await page.evaluate(() => window.runner.invoke('session.list', {}))).toEqual([]);
    await expect(section.getByText('Identificador do plano:', { exact: false })).toHaveCount(0);
  } finally {
    await app?.close(); await server.close(); await rm(dataDir, { recursive: true, force: true });
  }
});

test('com um só ambiente, a partida envia o plano verificado', async () => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-start-ui-')));
  const core = path.join(directory, 'core.mjs');
  await writeFile(core, `process.parentPort.on('message', ({data: {id, channel, payload}}) => {
    let result;
    if (channel === 'catalog.list') result = [{ id:'fixture', defaultBranch:'main', manifest:{ displayName:'Fixture', stages:{prod:{}}, platforms:{web:{}}, variants:[] } }];
    else if (channel === 'session.plan') result = {status:'READY', items:[], planDigest:'a'.repeat(64), commitSha:'b'.repeat(40)};
    else if (channel === 'session.start' && payload.planDigest && payload.intent.stage === 'prod') result = {id:'d34db33f-0000-4000-8000-000000000000', state:'STARTING'};
    else return process.parentPort.postMessage({id, ok:false, error:{code:'COMMAND_INVALID'}});
    process.parentPort.postMessage({id, ok:true, result});
  });`);
  const server = await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } });
  let app;
  try {
    await server.listen();
    app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: directory,
      MR_CORE_ENTRY: core, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
    const page = await app.firstWindow();
    const section = page.getByRole('region', { name: 'Nova sessão' });
    await section.getByLabel('Projeto', { exact: true }).selectOption('fixture');
    const start = section.locator('.start-bar button');
    await expect(start).toBeEnabled();
    await start.click();
    await expect(page.getByRole('heading', { name: 'Sessões', exact: true })).toBeVisible();
  } finally {
    await app?.close(); await server.close(); await rm(directory, { recursive: true, force: true });
  }
});
