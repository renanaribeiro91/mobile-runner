import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const WIDTH = 270, HEIGHT = 585;

function phonePng(shade = 90, times = 1) {
  const width = WIDTH * times, height = HEIGHT * times;
  const rows = Buffer.alloc((width * 3 + 1) * height, shade);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const fakeCore = [
  'import { appendFileSync, readFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = [];',
  '  else if (channel === "settings.get") result = {};',
  '  else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "logs.query") result = [];',
  '  else if (channel === "device.stream" && payload.action === "start") {',
  '    const send = body => process.parentPort.postMessage({ event: "device.screen", payload: { sessionId: payload.sessionId, ...body } });',
  '    appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n");',
  '    // endFirst: the first stream ends by itself, as when the device drops the picture; the next one answers.',
  '    if (data.endFirst && !globalThis.ended) { globalThis.ended = true; setTimeout(() => send({ kind: "end", reason: "DEVICE_STREAM_ENDED" }), 100); }',
  '    else setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); send({ kind: "image", data: Buffer.from(data.png, "base64") }); if (data.lastPng) for (const png of [data.png, data.png, data.png, data.lastPng]) send({ kind: "image", data: Buffer.from(png, "base64") }); }, 100);',
  '  } else if (channel === "device.capabilities") { result = { state: "ready", liveTouch: data.liveTouch === true };',
  '  } else if (channel === "device.touch") {',
  '    appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n");',
  '    if (data.touchDelay) { setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: {} }), data.touchDelay); return; }',
  '  } else if (channel === "device.act" || channel === "device.powerOff") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n"); if (channel === "device.act" && data.actDelay) { setTimeout(() => process.parentPort.postMessage({ id, ok: true, result: { ok: true } }), data.actDelay); return; } result = channel === "device.act" ? { ok: true } : { sent: true }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function start({ endFirst = false, liveTouch = false, touchDelay = 0, actDelay = 0, platform = 'android', lastPng } = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-input-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json'), calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(fixtureFile, JSON.stringify({ lastPng: lastPng?.toString('base64'), endFirst, liveTouch, touchDelay, actDelay, width: WIDTH, height: HEIGHT, png: phonePng(90, lastPng ? 5 : 1).toString('base64'),
    sessions: [{ id: ANDROID, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform, createdAt: new Date().toISOString(), device: 'Pixel 7 (mobile-runner-36)', screen: 'interactive', emulator: platform === 'android', simulator: platform === 'ios', readiness: 'APP_LAUNCHED' }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixtureFile, MR_TEST_CALLS: calls, VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  const all = async () => (await readFile(calls, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const received = async () => (await all()).filter(call => call.channel !== 'device.stream');
  const streams = async () => (await all()).filter(call => call.channel === 'device.stream' && call.payload.action === 'start').length;
  return { page, received, streams, close: async () => { await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

test('toque e deslize do aparelho chegam ao core como device.act sem checagem, em pixels do aparelho; o botão de energia chama device.powerOff', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await page.waitForTimeout(600);
    const box = await screen.boundingBox();
    const scale = Math.min(box.width / WIDTH, box.height / HEIGHT);
    const shown = { w: WIDTH * scale, h: HEIGHT * scale };
    const origin = { x: box.x + (box.width - shown.w) / 2, y: box.y + (box.height - shown.h) / 2 };
    const at = (x, y) => ({ x: origin.x + x * scale, y: origin.y + y * scale });

    const tap = at(100, 200);
    await page.mouse.move(tap.x, tap.y); await page.mouse.down(); await page.mouse.up();
    const from = at(135, 450), to = at(135, 150);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 6 }); await page.mouse.up();

    await expect.poll(async () => (await runner.received()).length).toBe(2);
    const [tapped, swiped] = await runner.received();
    const near = (value, expected) => Math.abs(value - expected) <= 2;
    expect(tapped.channel).toBe('device.act');
    expect(tapped.payload).toMatchObject({ sessionId: ANDROID, action: 'tap', check: false });
    expect(near(tapped.payload.at.x, 100) && near(tapped.payload.at.y, 200)).toBe(true);
    expect(swiped.payload).toMatchObject({ sessionId: ANDROID, action: 'swipe', check: false });
    expect(near(swiped.payload.at.x, 135) && near(swiped.payload.at.y, 450)).toBe(true);
    expect(near(swiped.payload.to.x, 135) && near(swiped.payload.to.y, 150)).toBe(true);
    expect(swiped.payload.durationMs).toBeGreaterThanOrEqual(50);
    expect(swiped.payload.path.length).toBeGreaterThan(2);
    expect(swiped.payload.path[0]).toMatchObject({ t: 0 });
    expect(near(swiped.payload.path[0].y, 450) && near(swiped.payload.path.at(-1).y, 150)).toBe(true);
    expect(swiped.payload.path.map(point => point.t)).toEqual([...swiped.payload.path.map(point => point.t)].sort((one, other) => one - other));

    await page.getByRole('toolbar', { name: 'Ações da sessão' }).getByLabel('Mais ações').click();
    await page.getByRole('menuitem', { name: 'Desligar o emulador' }).click();
    await expect.poll(async () => (await runner.received()).at(-1)?.channel).toBe('device.powerOff');
    expect((await runner.received()).at(-1).payload).toEqual({ sessionId: ANDROID });
  } finally { await runner.close(); }
});

async function screenPoints(page) {
  const screen = page.getByTestId('device-screen');
  await expect(screen).toBeVisible();
  await page.waitForTimeout(600);
  const box = await screen.boundingBox();
  const scale = Math.min(box.width / WIDTH, box.height / HEIGHT);
  const origin = { x: box.x + (box.width - WIDTH * scale) / 2, y: box.y + (box.height - HEIGHT * scale) / 2 };
  return (x, y) => ({ x: origin.x + x * scale, y: origin.y + y * scale });
}

test('com toque ao vivo, o aparelho acompanha o mouse: down, move e up chegam como device.touch e nenhum device.act sai', async () => {
  test.setTimeout(90000);
  const runner = await start({ liveTouch: true });
  const { page } = runner;
  try {
    const at = await screenPoints(page);
    const from = at(135, 450), to = at(135, 150);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 12 }); await page.mouse.up();
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.phase).toBe('up');
    const sent = await runner.received();
    expect(sent.every(call => call.channel === 'device.touch')).toBe(true);
    expect(sent[0].payload).toMatchObject({ sessionId: ANDROID, phase: 'down' });
    expect(sent.slice(1, -1).every(call => call.payload.phase === 'move')).toBe(true);
    expect(sent.slice(1, -1).length).toBeGreaterThan(0);
    const near = (value, expected) => Math.abs(value - expected) <= 2;
    expect(near(sent[0].payload.x, 135) && near(sent[0].payload.y, 450)).toBe(true);
    expect(near(sent.at(-1).payload.x, 135) && near(sent.at(-1).payload.y, 150)).toBe(true);

    const tap = at(100, 200);
    await page.mouse.move(tap.x, tap.y); await page.mouse.down(); await page.mouse.up();
    await expect.poll(async () => (await runner.received()).length).toBe(sent.length + 2);
    expect((await runner.received()).slice(-2).map(call => call.payload.phase)).toEqual(['down', 'up']);
  } finally { await runner.close(); }
});

for (const platform of ['android', 'ios']) test(`com toque ao vivo, a roda do mouse arrasta a tela enquanto gira e solta quando para (${platform})`, async () => {
  test.setTimeout(90000);
  const runner = await start({ liveTouch: true, platform });
  const { page } = runner;
  try {
    const at = await screenPoints(page), middle = at(135, 300);
    await page.mouse.move(middle.x, middle.y);
    // A wheel barely turned is still a drag, never a tap where the pointer is.
    await page.mouse.wheel(0, 1);
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.phase).toBe('up');
    const small = await runner.received();
    expect(small.every(call => call.channel === 'device.touch')).toBe(true);
    expect(small[0].payload.y - small.at(-1).payload.y).toBeGreaterThanOrEqual(HEIGHT * 0.02 - 1);
    for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 20); await page.waitForTimeout(20); }
    await expect.poll(async () => (await runner.received()).length > small.length && (await runner.received()).at(-1).payload.phase).toBe('up');
    const turned = (await runner.received()).slice(small.length).map(call => call.payload);
    expect(turned[0].phase).toBe('down');
    expect(turned.filter(call => call.phase === 'move').length).toBeGreaterThan(1);
    expect(turned[0].y).toBeGreaterThan(turned.at(-1).y);
    // At the very edge the finger still goes the way the wheel turns.
    for (const [y, wheel] of [[8, 20], [HEIGHT - 8, -20]]) {
      const before = (await runner.received()).length, edge = at(135, y);
      await page.mouse.move(edge.x, edge.y); await page.mouse.wheel(0, wheel);
      await expect.poll(async () => (await runner.received()).length > before && (await runner.received()).at(-1).payload.phase).toBe('up');
      const [down, ...rest] = (await runner.received()).slice(before).map(call => call.payload);
      expect(Math.sign(down.y - rest.at(-1).y)).toBe(Math.sign(wheel));
    }
  } finally { await runner.close(); }
});

test('com o aparelho lento para responder, o movimento é coalescido: no máximo um move em voo e só o último ponto espera; o up chega depois, no ponto final', async () => {
  test.setTimeout(90000);
  const runner = await start({ liveTouch: true, touchDelay: 300 });
  const { page } = runner;
  try {
    const at = await screenPoints(page);
    const from = at(135, 500), to = at(135, 100);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 40 }); await page.mouse.up();
    await expect.poll(async () => (await runner.received()).at(-1)?.payload.phase, { timeout: 10000 }).toBe('up');
    const phases = (await runner.received()).map(call => call.payload.phase);
    expect(phases[0]).toBe('down');
    expect(phases.filter(phase => phase === 'move').length).toBeLessThanOrEqual(3);
    expect(phases.filter(phase => phase === 'up').length).toBe(1);
    expect(Math.abs((await runner.received()).at(-1).payload.y - 100)).toBeLessThanOrEqual(2);
  } finally { await runner.close(); }
});

test('no iPhone, que não segue o dedo, o gesto vai ao soltar e a tela desenha o rastro enquanto o ponteiro anda', async () => {
  test.setTimeout(90000);
  const runner = await start({ platform: 'ios' });
  const { page } = runner;
  try {
    const at = await screenPoints(page);
    const from = at(135, 450), to = at(135, 150);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 8 });
    const trail = page.locator('.drag-trail polyline');
    await expect.poll(async () => ((await trail.getAttribute('points')) ?? '').trim().split(' ').length).toBeGreaterThan(2);
    expect(await runner.received()).toEqual([]);
    await page.mouse.up();
    await expect.poll(async () => (await runner.received()).length).toBe(1);
    expect((await runner.received())[0]).toMatchObject({ channel: 'device.act', payload: { action: 'swipe' } });
    await expect.poll(async () => await trail.getAttribute('points')).toBe('');
  } finally { await runner.close(); }
});

test('as teclas Voltar, Início e Apps recentes do aparelho chegam ao core como device.act, sem checagem', async () => {
  test.setTimeout(60000);
  const runner = await start();
  const { page } = runner;
  try {
    await expect(page.getByTestId('device-screen')).toBeVisible();
    const keys = page.getByRole('group', { name: 'Teclas do aparelho' });
    for (const name of ['Voltar', 'Início', 'Apps recentes']) await keys.getByRole('button', { name }).click();
    await expect.poll(async () => (await runner.received()).filter(call => call.channel === 'device.act').length).toBe(3);
    const sent = (await runner.received()).filter(call => call.channel === 'device.act').map(call => call.payload);
    for (const payload of sent) expect(payload).toMatchObject({ sessionId: ANDROID, check: false });
    expect(sent.map(payload => JSON.stringify(payload))).toEqual([expect.stringContaining('back'), expect.stringContaining('home'), expect.stringContaining('apps')]);
  } finally { await runner.close(); }
});

test('quando a transmissão da tela termina, Reconectar abre a tela de novo', async () => {
  test.setTimeout(60000);
  const runner = await start({ endFirst: true });
  const { page } = runner;
  try {
    const again = page.getByRole('button', { name: 'Reconectar' });
    await expect(again).toBeVisible();
    await again.click();
    await expect(page.getByTestId('device-screen')).toBeVisible();
    await expect(again).toBeHidden();
    expect(await runner.streams()).toBe(2);
  } finally { await runner.close(); }
});

test('um toque que espera o controle ficar pronto mostra "Preparando o toque…" e é entregue quando pronto', async () => {
  const runner = await start({ actDelay: 1800 });
  try {
    const { page } = runner;
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await page.waitForTimeout(600);
    const box = await screen.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByText('Preparando o toque…')).toBeVisible();
    await expect(page.getByText('Preparando o toque…')).toBeHidden({ timeout: 5000 });
    expect((await runner.received()).filter(call => call.channel === 'device.act')).toHaveLength(1);
  } finally { await runner.close(); }
});

test('Simulador ainda só com a imagem: o toque da pessoa é entregue, sem aviso e sem pedir nada', async () => {
  const runner = await start({ platform: 'ios' });
  try {
    const { page } = runner;
    const screen = page.getByTestId('device-screen');
    await expect(screen).toBeVisible();
    await page.waitForTimeout(600);
    const box = await screen.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await runner.received()).filter(call => call.channel === 'device.act' || call.channel === 'device.touch').length).toBe(1);
    await expect(page.getByText(/automatizador/)).toHaveCount(0);
  } finally { await runner.close(); }
});

test('uma rajada de imagens termina na última: a tela parada nunca fica numa imagem velha', async () => {
  test.setTimeout(90000);
  const runner = await start({ lastPng: phonePng(230, 5) });
  const { page } = runner;
  try {
    const at = await screenPoints(page), middle = at(135, 300);
    const shade = async () => {
      const shot = (await page.screenshot({ clip: { x: middle.x, y: middle.y, width: 1, height: 1 } })).toString('base64');
      return page.evaluate(async data => { const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))])), canvas = new OffscreenCanvas(1, 1), pen = canvas.getContext('2d'); pen.drawImage(image, 0, 0); return pen.getImageData(0, 0, 1, 1).data[0]; }, shot);
    };
    await expect.poll(shade).toBeGreaterThan(200);
  } finally { await runner.close(); }
});
