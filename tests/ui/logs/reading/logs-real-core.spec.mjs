import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { createServer } from '../../support/page/renderer.mjs';

const run = promisify(execFile);

test('Electron exibe, filtra e exporta eventos persistidos pelo Core real', async () => {
  test.setTimeout(90000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-real-logs-')));
  let server, app;
  try {
    // O seed roda em processo separado: o Playwright já importou dataDir na configuração.
    const seed = `import { rm, writeFile } from 'node:fs/promises';
      import path from 'node:path';
      import { createSession } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/sessions/application/store/session-store.mjs')).href)};
      import { createLogStore } from ${JSON.stringify(pathToFileURL(path.resolve('src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs')).href)};
      const session = await createSession(process.env.MR_DATA_DIR);
      await rm(path.join(session.root, 'session.json'));
      await writeFile(path.join(session.root, 'state.json'), JSON.stringify({
        ...session.state, schemaVersion: 2, state: 'STOPPED', repositoryId: 'travel.planner',
        stage: 'dsv', platform: 'web',
      }));
      const store = createLogStore({ sessionRoot: session.root, sessionId: session.state.id });
      const ts = new Date().toISOString();
      await store.append({ channel: 'build', severity: 'error', ts, code: 'BUILD_FAILED',
        message: 'Falha de compilação token=UI_REAL_CORE_CANARY' });
      await store.append({ channel: 'runner', severity: 'info', ts, code: 'SESSION_STOPPED',
        message: 'Sessão finalizada' });
      await store.append({ channel: 'build', severity: 'info', ts, code: 'PHASE_TIMING',
        message: 'Compilar levou 7 s.' });
      await store.close();`;
    await run(process.execPath, ['--input-type=module', '-e', seed], {
      env: { ...process.env, MR_DATA_DIR: dataDir }, timeout: 15000,
    });

    server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
    await server.listen();
    const { MR_CORE_ENTRY: _ignored, ...baseEnv } = process.env;
    app = await electron.launch({ args: ['.'], env: {
      ...baseEnv, MR_DATA_DIR: dataDir, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0],
    } });
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(page.getByLabel('Sessão', { exact: true })).toBeVisible();
    await expect(page.getByTestId('log-view')).toContainText('Falha de compilação');
    await expect(page.getByTestId('log-view')).not.toContainText('UI_REAL_CORE_CANARY');

    await page.getByRole('button', { name: /^Build \d/ }).click();
    await expect(page.getByTestId('log-view')).not.toContainText('Sessão finalizada');
    const savedLogs = async () => {
      const name = (await readdir(path.join(dataDir, 'recordings')).catch(() => [])).find(item => item.endsWith('.md'));
      return name ? readFile(path.join(dataDir, 'recordings', name), 'utf8') : '';
    };
    await page.getByRole('button', { name: 'Salvar logs' }).click();
    await expect.poll(savedLogs, { timeout: 10000 }).toContain('Falha de compilação');
    const exported = await savedLogs();
    expect(exported).not.toContain('UI_REAL_CORE_CANARY');
    expect(exported).not.toContain('Sessão finalizada');
    expect(exported).not.toContain('levou 7 s');
  } finally {
    await app?.close();
    await server?.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
