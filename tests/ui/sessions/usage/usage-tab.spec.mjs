import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ID = '44444444-4444-4444-8444-444444444444';
// A scripted core that answers what the fixture says at that moment, and tells the window when the test asks.
const fakeCore = [
  'import { readFileSync, watchFile } from "node:fs";',
  'const read = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'watchFile(process.env.MR_TEST_FIXTURE, { interval: 50 }, () => { for (const [event, payload] of [["usage.changed", { sessionId: "' + ID + '" }], ["session.changed", read()["session.list"][0]]]) process.parentPort.postMessage({ event, payload }); });',
  'process.parentPort.on("message", ({ data: { id, channel } }) => process.parentPort.postMessage({ id, ok: true, result: read()[channel] ?? (["catalog.list", "logs.query"].includes(channel) ? [] : {}) }));',
].join('\n');
const row = (name, requests, sent, cached, written) => ({ name, requests, sent, cached, written });

test('a aba Tokens só existe na sessão que um agente usou, acompanha o gasto e fica depois que ela termina', async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-tokens-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixture = path.join(dataDir, 'fixture.json');
  const script = (state, usage) => writeFile(fixture, JSON.stringify({ 'session.usage': usage, 'session.list': [{ id: ID, repositoryId: 'loja', state, stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), serverUrl: 'http://127.0.0.1:4200', port: 4200 }] }));
  const none = { requests: 0, sent: 0, cached: 0, written: 0, unmeasured: 0, unknown: 0, actions: [], agents: [], skills: [] };
  const used = { ...none, requests: 2, sent: 1500, cached: 98500, written: 40, actions: [row('Ler a tela', 2, 1500, 98500, 40)], agents: [row('Conversa principal', 2, 1500, 98500, 40)] };
  await script('APP_READY', none);
  const server = await createServer();
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  try {
    const runner = await app.firstWindow();
    await runner.getByRole('button', { name: 'Sessões', exact: true }).click();
    await expect(runner.getByRole('tab', { name: 'Desempenho' })).toBeVisible();
    await expect(runner.getByRole('tab', { name: 'Tokens' })).toHaveCount(0);

    await script('APP_READY', used);
    await runner.getByRole('tab', { name: 'Tokens' }).click();
    const panel = runner.getByTestId('usage-panel');
    await expect(panel).toContainText('1.500');
    await expect(panel).toContainText('98% do que o Claude leu');
    await expect(panel).not.toContainText('Por agente');
    await expect(panel).not.toContainText('fora da soma');

    await script('APP_READY', { ...used, requests: 3, sent: 1700, unmeasured: 1, agents: [...used.agents, row('explorador', 1, 200, 0, 5)], skills: [row('runner-copiloto:validar', 1, 200, 0, 5)] });
    await expect(panel).toContainText('1.700');
    for (const text of ['Por agente', 'explorador', 'Por skill', 'runner-copiloto:validar', '1 pedido ficou fora da soma']) await expect(panel).toContainText(text);

    await script('STOPPED', used);
    await expect(runner.getByRole('tab')).toHaveText(['Logs', 'Tokens']);
    await expect(panel).toBeVisible();
    await runner.getByRole('tab', { name: 'Logs' }).click();
    await expect(panel).toHaveCount(0);
  } finally { await app.close(); await server.close(); }
});
