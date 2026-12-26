import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { agentSocketPath } from '../../../src/contexts/agents/infrastructure/agent-socket.mjs';
import { createProjectRepo } from '../support/projects/project-fixture.mjs';

const ask = (root, channel, payload) => new Promise((resolve, reject) => {
  const connection = net.createConnection(agentSocketPath(root)); let received = '';
  connection.setEncoding('utf8'); connection.on('error', reject);
  connection.on('connect', () => connection.write(`${JSON.stringify({ id: 1, channel, payload })}\n`));
  connection.on('data', chunk => { received += chunk; if (received.includes('\n')) { connection.destroy(); resolve(JSON.parse(received)); } });
});

test('o que o agente lembra do app é só dele: a página do projeto não mostra, a janela não alcança e o agente lista, liga e apaga', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-memory-ui-')));
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: root } });
  try {
    const page = await app.firstWindow();
    const folder = await createProjectRepo(path.join(root, 'loja-app'), { name: 'loja-app' });
    const { id: repositoryId } = await page.evaluate(target => window.runner.invoke('catalog.add', { path: target }), folder);
    await page.reload();
    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('button', { name: 'Projetos', exact: true }).click();
    await page.getByRole('button', { name: 'Abrir loja-app' }).click();
    await expect(page.getByRole('tab')).toHaveText(['Visão geral', 'Configuração', 'Variáveis']);
    expect(await page.evaluate(async project => { try { await window.runner.invoke('screens.known', { repositoryId: project }); return 'alcançou'; } catch { return 'recusado'; } }, repositoryId)).toBe('recusado');

    const added = await ask(root, 'screens.change', { repositoryId, op: 'notice_add', see: 'Novidades da versão', tap: 'Agora não' });
    expect(added.result.notices).toMatchObject([{ see: 'Novidades da versão', tap: 'Agora não', on: false }]);
    const { id } = added.result.notices[0];
    expect((await ask(root, 'screens.change', { repositoryId, op: 'notice_on', id })).result.notices[0].on).toBe(true);
    expect((await ask(root, 'screens.known', { repositoryId })).result.notices).toHaveLength(1);
    expect((await ask(root, 'screens.change', { repositoryId, op: 'notice_add', see: 'Avalie o app', tap: 'Confirmar' })).error.code).toBe('NOTICE_REFUSED');
    expect((await ask(root, 'screens.change', { repositoryId, op: 'notice_remove', id })).result.notices).toEqual([]);
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});
