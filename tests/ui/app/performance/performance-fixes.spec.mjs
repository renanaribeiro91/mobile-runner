import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const SIDE = 128;
/** A solid square the fake device streams: big enough for the browser's video encoder. */
function png() {
  const rows = Buffer.alloc((SIDE * 3 + 1) * SIDE, 90);
  for (let y = 0; y < SIDE; y++) rows[y * (SIDE * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(SIDE, 0); header.writeUInt32BE(SIDE, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const fixture = () => JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let timer;',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, size: payload?.bytes?.byteLength, id: payload?.id, extension: payload?.extension, name: payload?.name }) + "\\n");',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "session.list") result = fixture().sessions;',
  '  else if (channel === "logs.query") result = [];',
  '  else if (channel === "recording.save") result = { file: "/tmp/gravacao.webm" };',
  '  else if (channel === "device.stream" && payload.action === "start") {',
  '    process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "meta", width: 128, height: 128, interactive: true } });',
  '    timer = setInterval(() => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, kind: "image", data: Buffer.from(fixture().png, "base64") } }), 100);',
  '  } else if (channel === "device.stream") clearInterval(timer);',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

const session = (id, state, minutes) => ({ id, repositoryId: 'banco', state, stage: 'dsv', platform: 'web', createdAt: new Date(Date.now() - minutes * 60000).toISOString(), serverUrl: 'http://127.0.0.1:4200' });
const ended = count => Array.from({ length: count }, (_, at) => session(`66666666-6666-4666-8666-${String(at).padStart(12, '0')}`, 'STOPPED', 60 + at));

async function start(data) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-perf-')));
  const calls = path.join(dataDir, 'calls.log');
  await writeFile(calls, '');
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json');
  await writeFile(fixtureFile, JSON.stringify({ png: png(), ...data }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'),
    MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  const seen = channel => readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel);
  return { page, seen, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('Gravar manda cada trecho ao núcleo enquanto grava e fecha com um salvar sem bytes', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [{ ...session(ANDROID, 'APP_READY', 5), platform: 'android', device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' }] });
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    const bar = page.getByRole('toolbar', { name: 'Ações do aparelho' });
    await bar.getByRole('button', { name: /Gravar/ }).click();
    await expect.poll(() => runner.seen('recording.append').length, { timeout: 15000 }).toBeGreaterThan(0);
    await bar.getByRole('button', { name: /Parar/ }).click();
    await expect.poll(() => runner.seen('recording.save').length, { timeout: 15000 }).toBe(1);
    const [append] = runner.seen('recording.append'), [save] = runner.seen('recording.save');
    expect(append.size).toBeGreaterThan(0);
    expect(save.id).toBe(append.id);
    expect(save.size).toBeUndefined();
    expect(save.name).toMatch(/^Projeto-gravacao$/);
    await expect(page.getByTestId('saved-notice')).toContainText('Salvo em /tmp');
  } finally { await runner.close(); }
});

test('Capturar salva pelo núcleo com o nome do projeto e avisa onde, e o aviso some sozinho', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [{ ...session(ANDROID, 'APP_READY', 5), platform: 'android', device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' }] });
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await page.getByRole('toolbar', { name: 'Ações do aparelho' }).getByRole('button', { name: 'Capturar' }).click();
    await expect.poll(() => runner.seen('recording.save').length, { timeout: 15000 }).toBe(1);
    expect(runner.seen('recording.append')[0]).toMatchObject({ extension: 'png' });
    expect(runner.seen('recording.save')[0].name).toMatch(/^Projeto-captura$/);
    const notice = page.getByTestId('saved-notice');
    await expect(notice).toContainText('Salvo em /tmp');
    await expect(notice.getByRole('button', { name: 'Mostrar na pasta' })).toBeVisible();
    await expect(notice).toHaveCount(0, { timeout: 15000 });
  } finally { await runner.close(); }
});

test('o espelho é pintado por um Worker: o canvas da página foi entregue a ele e recebe o quadro; a captura vem dele, em PNG', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [{ ...session(ANDROID, 'APP_READY', 5), platform: 'android', device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' }] });
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    const canvas = page.getByTestId('device-screen');
    await expect.poll(() => canvas.evaluate(node => node.width), { timeout: 15000 }).toBe(SIDE);
    expect(await canvas.evaluate(node => { try { node.getContext('2d'); return 'página'; } catch { return 'worker'; } })).toBe('worker');
    await page.getByRole('toolbar', { name: 'Ações do aparelho' }).getByRole('button', { name: 'Capturar' }).click();
    await expect.poll(() => runner.seen('recording.append').length, { timeout: 15000 }).toBeGreaterThan(0);
    const [append] = runner.seen('recording.append');
    expect(append.extension).toBe('png');
    expect(append.size).toBeGreaterThan(100);
  } finally { await runner.close(); }
});

test('Parar pergunta só quando há uma gravação em andamento; sem ela, para direto', async () => {
  test.setTimeout(90000);
  const runner = await start({ sessions: [{ ...session(ANDROID, 'APP_READY', 5), platform: 'android', device: 'Pixel 7', appStatus: 'OPEN', screen: 'interactive' }] });
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    const bar = page.getByRole('toolbar', { name: 'Ações do aparelho' });
    await bar.getByRole('button', { name: /Gravar/ }).click();
    await expect(bar.getByRole('button', { name: /Parar gravação/ })).toBeVisible();
    await page.getByTestId('session-stop').click();
    const dialog = page.getByRole('dialog', { name: /^Parar / });
    await expect(dialog).toContainText('A gravação em andamento termina e é salva.');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    expect(runner.seen('session.stop')).toHaveLength(0);
    await bar.getByRole('button', { name: /Parar gravação/ }).click();
    await expect(bar.getByRole('button', { name: /Gravar/ })).toBeVisible();
    await page.getByTestId('session-stop').click();
    await expect.poll(() => runner.seen('session.stop').length).toBe(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally { await runner.close(); }
});

test('Navegar entre telas não consulta os projetos de novo', async () => {
  test.setTimeout(60000);
  const runner = await start({ sessions: [] });
  const { page } = runner;
  try {
    await expect.poll(() => runner.seen('catalog.list').length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Ajuda', exact: true }).click();
    await page.waitForTimeout(500);
    const before = runner.seen('catalog.list').length;
    for (const name of ['Ajustes', 'Ajuda', 'Ajustes', 'Ajuda']) { await page.getByRole('button', { name, exact: true }).click(); await page.waitForTimeout(150); }
    await page.waitForTimeout(500);
    expect(runner.seen('catalog.list').length).toBe(before);
  } finally { await runner.close(); }
});

test('Sessões anteriores mostram 50 por vez e "Mostrar mais" traz o resto', async () => {
  test.setTimeout(60000);
  const runner = await start({ sessions: ended(60) });
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Sessões', exact: true }).click();
    await page.locator('#session-pick').selectOption({ label: 'Todas as sessões' });
    const history = page.getByRole('region', { name: 'Sessões anteriores' });
    await expect(history.getByTestId('session-card')).toHaveCount(50);
    await page.getByRole('button', { name: /Mostrar mais 10 de 10/ }).click();
    await expect(history.getByTestId('session-card')).toHaveCount(60);
  } finally { await runner.close(); }
});
