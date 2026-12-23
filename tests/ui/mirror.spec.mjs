import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from './renderer.mjs';

/** A picture of one color: what the screen shows tells which phone it is. */
function png(width, height, [r, g, b]) {
  const row = Buffer.alloc(width * 3 + 1);
  for (let x = 0; x < width; x++) { row[x * 3 + 1] = r; row[x * 3 + 2] = g; row[x * 3 + 3] = b; }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const fakeCore = `
import { appendFileSync, existsSync, readFileSync, unlinkSync } from 'node:fs';
const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, 'utf8')), files = new Map(), on = new Set();
const note = body => appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify(body) + '\\n');
const event = (name, payload) => process.parentPort.postMessage({ event: name, payload });
const send = (deviceId, body) => event('device.screen', { deviceId, ...body });
const picture = (id, turned) => { const [width, height] = turned ? data.sizes[id].toReversed() : data.sizes[id]; send(id, { kind: 'meta', width, height, interactive: false }); send(id, { kind: 'image', data: Buffer.from(turned ? data.turned[id] : data.png[id], 'base64') }); };
let automator = false;
const off = { kind: 'off', text: 'Para mostrar a tela do iPhone, o Runner abre nele o automatizador, que está desligado.' };
setInterval(() => {
  if (!existsSync(process.env.MR_TEST_ORDER)) return;
  const order = JSON.parse(readFileSync(process.env.MR_TEST_ORDER, 'utf8')); unlinkSync(process.env.MR_TEST_ORDER);
  if (order.lost) send(order.lost, { kind: 'lost', text: order.text });
  if (order.end) send(order.end, { kind: 'end', reason: 'DEVICE_STREAM_ENDED' });
  if (order.picture) picture(order.picture, order.turned);
  if (order.task) event('window.task', order.task);
}, 50);
process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
  let result = {};
  if (channel === 'catalog.list' || channel === 'session.list' || channel === 'logs.query') result = [];
  else if (channel === 'mirror.phones') result = { limit: 2, phones: data.phones, control: { enabled: automator, declined: false } };
  else if (channel === 'device.agentControl') { note({ channel, ...payload }); automator = payload.enabled; result = { enabled: automator, declined: !automator }; for (const deviceId of on) if (deviceId === 'iphone') { if (automator) { send(deviceId, { kind: 'wait', text: 'o automatizador está abrindo no iPhone' }); setTimeout(() => picture(deviceId), 400); } else send(deviceId, off); } }
  else if (channel === 'device.stream') { note({ channel, ...payload }); if (payload.action === 'start') { on.add(payload.deviceId); setTimeout(() => payload.deviceId === 'iphone' && !automator ? send('iphone', off) : picture(payload.deviceId), 80); } else on.delete(payload.deviceId); result = { streaming: payload.action === 'start' }; }
  else if (channel === 'recording.append') { files.set(payload.id, (files.get(payload.id) ?? 0) + payload.bytes.byteLength); if (payload.extension === 'png') appendFileSync(process.env.MR_DATA_DIR + '/shot.png', payload.bytes); }
  else if (channel === 'recording.save') { note({ channel, name: payload.name, extension: payload.extension, bytes: files.get(payload.id), session: payload.sessionId ?? null }); result = { file: '/tmp/recordings/' + payload.name + '.' + payload.extension }; }
  else if (channel === 'task.done') note({ channel, ...payload });
  process.parentPort.postMessage({ id, ok: true, result });
});`;

const GALAXY = { id: 'galaxy', platform: 'android', name: 'Galaxy S23', connection: 'usb', ready: true };
const PIXEL = { id: 'pixel', platform: 'android', name: 'Pixel 8', connection: 'wifi', ready: true };
const IPHONE = { id: 'iphone', platform: 'ios', name: 'iPhone de Bia', connection: 'wifi', ready: true };
const LOCKED = { id: 'moto', platform: 'android', name: 'Moto G', connection: 'usb', ready: false, missing: 'Aceite a depuração USB na tela do celular.' };
const RED = [220, 20, 20], BLUE = [20, 20, 220];

async function start(phones) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-mirror-')));
  const file = name => path.join(dataDir, name);
  await writeFile(file('core.mjs'), fakeCore); await writeFile(file('calls.jsonl'), '');
  await writeFile(file('fixture.json'), JSON.stringify({ phones, sizes: { galaxy: [180, 390], pixel: [200, 400], iphone: [180, 390] },
    png: { galaxy: png(180, 390, RED), pixel: png(200, 400, BLUE), iphone: png(180, 390, BLUE) }, turned: { galaxy: png(390, 180, RED), pixel: png(400, 200, BLUE) } }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: file('core.mjs'), MR_TEST_FIXTURE: file('fixture.json'), MR_TEST_CALLS: file('calls.jsonl'), MR_TEST_ORDER: file('order.json'), VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  const calls = async channel => (await readFile(file('calls.jsonl'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel);
  return { page, app, calls, shot: () => readFile(file('shot.png')), order: body => writeFile(file('order.json'), JSON.stringify(body)),
    open: () => page.getByRole('button', { name: 'Espelhamento', exact: true }).click(),
    tile: name => page.getByRole('article', { name }),
    close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('espelha dois lado a lado, na mesma altura e cada um na própria proporção; o que falta aparece na lista', async () => {
  test.setTimeout(90000);
  const runner = await start([GALAXY, PIXEL, LOCKED]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.getByRole('heading', { name: 'Escolha um celular' })).toBeVisible();
    await expect(page.getByText(LOCKED.missing)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Espelhar Moto G' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Espelhar Galaxy S23' }).click();
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo · USB');
    await expect(page.getByRole('heading', { name: 'Colocar outro ao lado' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trocar os lados' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Espelhar Pixel 8' }).click();
    await expect(runner.tile('Pixel 8')).toContainText('Ao vivo · Wi-Fi');
    await expect(page.locator('.mirror-add')).toHaveCount(0);

    const box = name => runner.tile(name).locator('canvas').boundingBox();
    const [left, right] = [await box('Galaxy S23'), await box('Pixel 8')];
    expect(left.x).toBeLessThan(right.x);
    expect(Math.abs(left.height - right.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(left.width / left.height - 180 / 390)).toBeLessThan(0.02);
    expect(Math.abs(right.width / right.height - 200 / 400)).toBeLessThan(0.02);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await page.getByRole('button', { name: 'Trocar os lados' }).click();
    await expect.poll(async () => (await box('Galaxy S23')).x > (await box('Pixel 8')).x).toBe(true);
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
    expect((await runner.calls('device.stream')).filter(call => call.action === 'start')).toHaveLength(2);

    await runner.order({ picture: 'pixel', turned: true });
    await expect.poll(async () => { const now = await box('Pixel 8'); return now.width > now.height; }).toBe(true);

    await runner.tile('Galaxy S23').getByRole('button', { name: 'Remover' }).click();
    await expect(page.getByRole('heading', { name: 'Colocar outro ao lado' })).toBeVisible();
    await expect.poll(async () => (await runner.calls('device.stream')).at(-1)).toMatchObject({ deviceId: 'galaxy', action: 'stop' });
  } finally { await runner.close(); }
});

test('a chave do automatizador só aparece com um iPhone; desligada, o iPhone diz o que falta e liga ali mesmo, sem mexer no Android', async () => {
  test.setTimeout(90000);
  const runner = await start([GALAXY, IPHONE]);
  const { page } = runner;
  try {
    await runner.open();
    const automator = page.getByRole('switch', { name: 'Automatizador do iPhone' });
    await expect(automator).not.toBeChecked();
    for (const name of ['Galaxy S23', 'iPhone de Bia']) await page.getByRole('button', { name: `Espelhar ${name}` }).click();
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
    await expect(runner.tile('iPhone de Bia')).toContainText('o Runner abre nele o automatizador, que está desligado');
    if (process.env.MR_TEST_PICTURE) await page.screenshot({ path: process.env.MR_TEST_PICTURE });
    await page.getByRole('button', { name: 'Ligar e mostrar' }).click();
    await expect(runner.tile('iPhone de Bia')).toContainText('Ao vivo');
    await expect(automator).toBeChecked();
    expect((await runner.calls('device.agentControl')).at(-1)).toMatchObject({ mirror: true, enabled: true });
    await automator.click();
    await expect(runner.tile('iPhone de Bia')).toContainText('que está desligado');
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
  } finally { await runner.close(); }
});

test('sem iPhone por perto não há chave, e o que fazer fala de cabo e de Wi-Fi', async () => {
  test.setTimeout(90000);
  const runner = await start([]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.locator('.mirror-setup')).toContainText('Wi-Fi');
    await expect(page.getByRole('switch', { name: 'Automatizador do iPhone' })).toHaveCount(0);
  } finally { await runner.close(); }
});

test('o que cai guarda o lugar e volta sozinho, sem derrubar o outro; o que parou tem Tentar de novo', async () => {
  test.setTimeout(90000);
  const runner = await start([GALAXY, PIXEL]);
  const { page } = runner;
  try {
    await runner.open();
    for (const name of ['Galaxy S23', 'Pixel 8']) await page.getByRole('button', { name: `Espelhar ${name}` }).click();
    await expect(page.getByText('Ao vivo')).toHaveCount(2);
    await runner.order({ lost: 'galaxy', text: 'Desbloqueie o celular.' });
    const fallen = runner.tile('Galaxy S23');
    await expect(fallen).toContainText('Reconectando');
    await expect(fallen).toContainText('Conexão perdida. A imagem volta sozinha.');
    await expect(fallen).toContainText('Desbloqueie o celular.');
    await expect(runner.tile('Pixel 8')).toContainText('Ao vivo');
    await runner.order({ picture: 'galaxy' });
    await expect(fallen).toContainText('Ao vivo');
    await runner.order({ end: 'galaxy' });
    await fallen.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(fallen).toContainText('Ao vivo');
  } finally { await runner.close(); }
});

test('Capturar e Gravar salvam um arquivo só com os dois; Apresentar deixa só os celulares e Esc volta', async () => {
  test.setTimeout(90000);
  const runner = await start([GALAXY, PIXEL]);
  const { page } = runner;
  try {
    await runner.open();
    for (const name of ['Galaxy S23', 'Pixel 8']) await page.getByRole('button', { name: `Espelhar ${name}` }).click();
    await expect(page.getByText('Ao vivo')).toHaveCount(2);
    await page.getByRole('button', { name: 'Capturar' }).click();
    await expect(page.getByTestId('saved-notice')).toBeVisible();
    const image = (await runner.shot()).toString('base64');
    const colors = await page.evaluate(async source => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(source), letter => letter.charCodeAt(0))]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0);
      const row = context.getImageData(0, Math.floor(bitmap.height * 0.6), bitmap.width, 1).data;
      const count = [0, 0]; for (let i = 0; i < row.length; i += 4) { if (row[i] > 180 && row[i + 2] < 60) count[0]++; if (row[i + 2] > 180 && row[i] < 60) count[1]++; }
      return count;
    }, image);
    expect(Math.min(...colors)).toBeGreaterThan(100);

    await page.getByRole('button', { name: 'Gravar' }).click();
    await expect(page.getByRole('button', { name: /Parar gravação/ })).toBeVisible();
    await page.getByRole('button', { name: 'Apresentar' }).click();
    await expect(page.getByRole('button', { name: 'Capturar' })).toBeHidden();
    await expect(runner.tile('Galaxy S23').getByRole('button', { name: 'Remover' })).toBeHidden();
    const stage = await page.locator('.mirror-stage').boundingBox(), size = await page.evaluate(() => [innerWidth, innerHeight]);
    expect([Math.round(stage.width), Math.round(stage.height)]).toEqual(size);
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Parar gravação/ }).click();
    await expect.poll(async () => (await runner.calls('recording.save')).length).toBe(2);
    const [shot, video] = await runner.calls('recording.save');
    expect(shot).toMatchObject({ name: 'espelhamento-captura', extension: 'png', session: null });
    expect(video).toMatchObject({ name: 'espelhamento-gravacao', session: null });
    expect(video.bytes).toBeGreaterThan(1000);
    expect((await runner.calls('device.stream')).filter(call => call.action === 'start')).toHaveLength(2);
  } finally { await runner.close(); }
});

test('sair da página pausa a imagem e voltar mostra de novo; o agente abre a página e faz o mesmo que os botões', async () => {
  test.setTimeout(90000);
  const runner = await start([GALAXY, PIXEL]);
  const { page } = runner;
  const ask = async (id, payload) => { await runner.order({ task: { id, task: 'mirror', payload } }); await expect.poll(async () => (await runner.calls('task.done')).some(call => call.id === id), { timeout: 20000 }).toBe(true); return (await runner.calls('task.done')).find(call => call.id === id); };
  const ids = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `00000000-0000-4000-8000-00000000000${n}`);
  try {
    await page.getByRole('button', { name: 'Projetos', exact: true }).click();
    expect(await ask(ids[0], { action: 'show', device: 'galaxy' })).toMatchObject({ ok: true, result: { showing: ['Galaxy S23'] } });
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
    expect(await ask(ids[1], { action: 'show', device: 'nenhum' })).toMatchObject({ ok: false, code: 'DEVICE_UNREACHABLE' });
    await page.getByRole('button', { name: 'Projetos', exact: true }).click();
    await expect.poll(async () => (await runner.calls('device.stream')).at(-1).action).toBe('stop');
    expect(await ask(ids[2], { action: 'capture' })).toMatchObject({ ok: true, result: { name: 'espelhamento-captura.png' } });
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
    await runner.order({ task: { id: ids[3], task: 'mirror', payload: { action: 'record_start' } } }); await page.waitForTimeout(120);
    expect(await ask(ids[6], { action: 'record_start' })).toMatchObject({ ok: false, code: 'RECORDING_ALREADY_RUNNING' });
    await expect.poll(async () => (await runner.calls('task.done')).find(call => call.id === ids[3])?.ok).toBe(true);
    await page.waitForTimeout(1200);
    expect(await ask(ids[4], { action: 'record_stop' })).toMatchObject({ ok: true });
    await page.getByRole('button', { name: 'Projetos', exact: true }).click();
    expect(await ask(ids[7], { action: 'record_stop' })).toMatchObject({ ok: false, code: 'RECORDING_NOT_RUNNING' });
    await expect(runner.tile('Galaxy S23')).toBeHidden();
    expect(await ask(ids[5], { action: 'hide', device: 'galaxy' })).toMatchObject({ ok: true, result: { showing: [] } });
    await expect(page.getByRole('heading', { name: 'Escolha um celular' })).toBeVisible();
  } finally { await runner.close(); }
});
