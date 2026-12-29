import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const SESSION = '33333333-3333-4333-8333-333333333333';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
/** The app is still being made; writing `<calls>.ready` makes it open. */
const fakeCore = [
  'import { appendFileSync, existsSync, readFileSync } from "node:fs";',
  'const calls = process.env.MR_TEST_CALLS, base = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'const session = () => existsSync(calls + ".ready") ? { ...base, state: "APP_READY", screen: "interactive", readiness: "APP_LAUNCHED", updatedAt: new Date().toISOString() } : base;',
  'const told = setInterval(() => { if (existsSync(calls + ".ready")) { clearInterval(told); process.parentPort.postMessage({ event: "session.changed", payload: { id: base.id } }); } }, 100);',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (["catalog.list", "logs.query"].includes(channel)) result = [];',
  '  else if (channel === "session.list") result = [session()];',
  '  else if (channel === "device.capabilities") result = { state: "ready", liveTouch: true };',
  '  else if (channel.startsWith("device.")) appendFileSync(calls, JSON.stringify({ channel, payload }) + "\\n");',
  '  if (channel === "device.stream" && payload.action === "start") {',
  '    const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  `    setTimeout(() => { send({ kind: "meta", width: 270, height: 585, interactive: true }); send({ kind: "image", data: Buffer.from("${PNG}", "base64") }); }, 50);`,
  '  }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

for (const platform of ['ios', 'android']) test(`${platform}: o aparelho aparece com o app ainda sendo gerado e já aceita o toque; captura chega quando o app abre, sem reabrir a tela`, async () => {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-early-')));
  const calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  await writeFile(calls, '');
  const fixtureFile = path.join(dataDir, 'fixture.json');
  const session = { id: SESSION, repositoryId: 'loja', state: 'STARTING', stage: 'dsv', platform, createdAt: new Date().toISOString(), device: 'Aparelho de teste', screen: 'preview' };
  await writeFile(fixtureFile, JSON.stringify(session));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const received = async () => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const touches = async () => (await received()).filter(call => ['device.act', 'device.touch'].includes(call.channel)).length;
  try {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await expect(page.locator('.device-frame')).toHaveAttribute('data-state', 'live');
    await expect(page.getByRole('list', { name: 'Etapas da sessão' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Início' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Capturar a tela' })).toBeHidden();
    await screen.click();
    await expect.poll(touches).toBeGreaterThan(0);
    const before = await touches();

    await writeFile(`${calls}.ready`, '');
    await expect(page.getByRole('button', { name: 'Capturar a tela' })).toBeVisible({ timeout: 15000 });
    await screen.click();
    await expect.poll(touches).toBeGreaterThan(before);
    expect((await received()).filter(call => call.channel === 'device.stream' && call.payload.action === 'start')).toHaveLength(1);
  } finally { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); }
});
