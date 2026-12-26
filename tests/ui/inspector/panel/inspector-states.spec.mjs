import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import net from 'node:net';
import { mkdtemp, realpath, writeFile, readFile, appendFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const WEB = '44444444-4444-4444-8444-444444444444';

// A scripted core: each inspector channel answers what the test wrote in the fixture at that moment, and every call is logged with its time.
const fakeCore = ({ hangPort }) => [
  'import { readFileSync, appendFileSync } from "node:fs";',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  const script = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  '  if (channel.startsWith("inspector.")) appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, at: Date.now() }) + "\\n");',
  '  const answer = channel === "inspector.open" ? { url: "http://127.0.0.1:' + hangPort + '/devtools/?t=1", via: "web" }',
  '    : channel === "session.list" ? script.sessions : channel === "catalog.list" ? [] : channel === "settings.get" ? {} : channel === "logs.query" ? [] : channel === "inspector.close" ? { closed: true } : script[channel];',
  '  if (answer && answer.fail) { process.parentPort.postMessage({ id, ok: false, error: { code: answer.fail, reason: answer.reason } }); return; }',
  '  process.parentPort.postMessage({ id, ok: true, result: answer ?? {} });',
  '});',
].join('\n');

test('cada aba do inspetor mostra o próprio estado: indisponível neutro, falha com Tentar de novo, iframe com prazo, poll com recuo e sem cobrir as outras abas', async () => {
  test.setTimeout(120000);
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-inspector-states-')));
  const hang = net.createServer(socket => { socket.on('error', () => {}); });
  await new Promise(resolve => hang.listen(0, '127.0.0.1', resolve));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore({ hangPort: hang.address().port }));
  const fixture = path.join(dataDir, 'fixture.json');
  const calls = path.join(dataDir, 'calls.log');
  await writeFile(calls, '');
  const metrics = { at: new Date().toISOString(), collected: false, heapUsedBytes: 4194304, heapTotalBytes: 8388608, domNodes: 120, documents: 1, eventListeners: 3, layouts: 2, styleRecalcs: 4, layoutSeconds: 0.01, scriptSeconds: 0.02 };
  const script = patch => writeFile(fixture, JSON.stringify({
    sessions: [{ id: WEB, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: 'web', createdAt: new Date().toISOString(), readiness: 'HTTP_READY', serverUrl: 'http://127.0.0.1:4200', port: 4200 }],
    'inspector.storage': { origin: 'http://x', kind: 'local', databases: [], items: [{ key: 'chave', value: 'valor' }] },
    'inspector.performance': { fail: 'INSPECTOR_FAILED', reason: 'A página não respondeu.' },
    'inspector.store': { fail: 'INSPECTOR_UNAVAILABLE', reason: 'Este app foi instalado sem Live Reload.' },
    ...patch,
  }));
  await script({});
  const server = await createServer();
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const timesOf = async channel => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel).map(call => call.at);
  try {
    const runner = await app.firstWindow();
    await runner.setViewportSize({ width: 1280, height: 900 });
    await runner.getByRole('button', { name: 'Sessões', exact: true }).click();
    // Desempenho falhou: motivo e Tentar de novo dentro da aba; as outras abas seguem funcionando.
    await runner.getByRole('tab', { name: 'Desempenho' }).click();
    const failed = runner.getByTestId('inspector-notice-performance');
    await expect(failed).toBeVisible();
    await expect(failed).toContainText('Não foi possível medir o Desempenho');
    await expect(failed.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(runner.getByRole('alert')).toHaveCount(1);

    // Store indisponível: neutro, com o motivo e sem alerta nem botão.
    await runner.getByRole('tab', { name: 'Inspetor' }).click();
    await runner.getByRole('tab', { name: 'Store' }).click();
    const unavailable = runner.getByTestId('inspector-notice-store');
    await expect(unavailable).toContainText('Store indisponível');
    await expect(unavailable).toContainText('Este app foi instalado sem Live Reload.');
    await expect(unavailable.getByRole('button')).toHaveCount(0);
    await expect(runner.getByRole('alert')).toHaveCount(0);

    // Armazenamento não é coberto pelos avisos das outras abas.
    await runner.getByRole('tab', { name: 'Armazenamento' }).click();
    await expect(runner.getByRole('cell', { name: 'chave', exact: true })).toBeVisible();
    await expect(runner.getByTestId('inspector-notice-performance')).toBeHidden();
    await expect(runner.getByTestId('inspector-notice-store')).toBeHidden();

    // O iframe que nunca carrega vira falha com prazo, dentro de Elementos.
    await runner.getByRole('tab', { name: 'Elementos' }).click();
    const frame = runner.getByTestId('inspector-notice-elements');
    await expect(frame).toContainText('Não foi possível abrir os Elementos', { timeout: 30000 });
    await expect(frame).toContainText('O inspetor não abriu a tempo.');
    await expect(frame.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(runner.getByTestId('inspector-notice-store')).toBeHidden();

    // Enquanto Desempenho não responde, o poll recua (2 s sem falha seria uma leitura a cada 2 s): sem aba aberta não lê.
    const before = (await timesOf('inspector.performance')).length;
    await runner.getByRole('tab', { name: 'Desempenho' }).click();
    const opened = Date.now();
    await runner.waitForTimeout(13000);
    const reads = (await timesOf('inspector.performance')).filter(at => at >= opened - 100);
    expect(reads.length, `leituras em 13 s com falha: ${reads.length} (antes ${before})`).toBeLessThanOrEqual(3);
    expect(reads.length).toBeGreaterThanOrEqual(2);

    // Tentar de novo lê já; ao responder, o aviso some e o poll volta a 2 s.
    await script({ 'inspector.performance': metrics });
    await failed.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(runner.getByTestId('performance-panel').getByText('Memória em uso')).toBeVisible();
    await expect(runner.getByTestId('inspector-notice-performance')).toHaveCount(0);
    const answered = Date.now();
    await runner.waitForTimeout(5300);
    expect((await timesOf('inspector.performance')).filter(at => at >= answered).length).toBeGreaterThanOrEqual(2);

    // Outra aba aberta: o poll de Desempenho para.
    await runner.getByRole('tab', { name: 'Logs' }).click();
    await runner.waitForTimeout(300);
    const left = Date.now();
    await runner.waitForTimeout(4500);
    expect((await timesOf('inspector.performance')).filter(at => at >= left).length).toBe(0);
  } finally { await app.close(); await server.close(); hang.close(); }
});
