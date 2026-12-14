import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';
import { killTree } from '../../src/infrastructure/process/kill-tree.mjs';
import { createProjectRepo } from './project-fixture.mjs';

for (const dev of [false, true]) test(`janela ${dev ? 'Vite' : 'build local'} chama doctor pelo utility process`, async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-electron-')));
  const server = dev ? await createServer({ configFile: 'vite.config.mjs', server: { port: 0 } }) : null;
  if (server) await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, ...(server ? { VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } : {}) } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ajustes' })).toBeVisible();
    expect(await page.evaluate(() => typeof process)).toBe('undefined');
    // A real project registered through the engine; its configuration contract declares two variables, names only.
    const { id } = await page.evaluate(path => window.runner.invoke('catalog.add', { path }), await createProjectRepo(path.join(dataDir, 'repo')));
    await page.evaluate(file => window.runner.invoke('settings.set', { corporateCaFile: file }), path.join(dataDir, 'ca.pem'));
    expect((await page.evaluate(() => window.runner.invoke('settings.get', {}))).corporateCaFile).toBe(path.join(dataDir, 'ca.pem'));
    await page.reload();
    await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await expect(page.locator('#certificate-title')).toBeVisible();
    await page.getByRole('button', { name: /^Verificar (de novo|ferramentas)$/ }).click();
    await expect(page.getByText('Detalhes para o suporte', { exact: true })).toHaveCount(0);
    expect((await page.evaluate(() => window.runner.invoke('catalog.list', {}))).map(entry => entry.id)).toEqual([id]);
    await page.evaluate(async id => window.runner.invoke('secrets.set', { scope: `${id}/dsv`, key: 'API_KEY', value: 'SENTINEL-1234567890' }), id);
    const environment = await page.evaluate(id => window.runner.invoke('secrets.status', { scope: `${id}/dsv` }), id);
    expect(environment.keys).toEqual(['API_KEY']);
    expect(JSON.stringify(environment)).not.toContain('SENTINEL-1234567890');
    const rejected = await page.evaluate(async () => {
      try { await window.runner.invoke('unknown', {}); return false; } catch { return true; }
    });
    expect(rejected).toBe(true);
    expect(await page.evaluate(async () => {
      try { await window.runner.invoke('doctor.run', { unexpected: true }); return false; } catch { return true; }
    })).toBe(true);
  } finally { await app.close(); await server?.close(); await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

test('utility process de teste inicia e encerra a árvore por IPC', async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-electron-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.resolve('tests/ui/spike-core.mjs'), MR_TEST_NODE: process.execPath } });
  let processIds;
  try {
    const page = await app.firstWindow();
    processIds = await page.evaluate(() => window.runner.invoke('session.start', { intent: { repositoryId: 'fixture', stage: 'dsv', platform: 'web', variant: '', sourceMode: 'local' }, planDigest: 'a'.repeat(64) }));
    expect(processIds.pid).toBeGreaterThan(1); expect(processIds.grandchild).toBeGreaterThan(1);
    const stopped = await page.evaluate(sessionId => window.runner.invoke('session.stop', { sessionId }), processIds.sessionId);
    expect(stopped.stopped).toBe(true);
    const grandchild = processIds.grandchild; processIds = null;
    expect(() => process.kill(grandchild, 0)).toThrow();
  } finally { if (processIds) await killTree(processIds.pid).catch(() => {}); await app.close(); await rm(dataDir, { recursive: true, force: true }); }
});

test('instalação Node exige clique e permite cancelar', async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-electron-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.resolve('tests/ui/spike-core.mjs') } });
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: /^Ajustes/ }).click();
    await page.getByRole('button', { name: 'Instalar Node 24' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Instalando' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'cancelada' })).toBeVisible();
  } finally { await app.close(); await rm(dataDir, { recursive: true, force: true }); }
});
