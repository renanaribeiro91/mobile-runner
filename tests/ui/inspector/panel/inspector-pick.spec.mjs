import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const ANDROID = '33333333-3333-4333-8333-333333333333';
const WIDTH = 270, HEIGHT = 585;

function phonePng() {
  const rows = Buffer.alloc((WIDTH * 3 + 1) * HEIGHT, 90);
  for (let y = 0; y < HEIGHT; y++) rows[y * (WIDTH * 3 + 1)] = 0;
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8 + data.length + 4); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(WIDTH, 0); header.writeUInt32BE(HEIGHT, 4); header[8] = 8; header[9] = 2;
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
  '    else setTimeout(() => { send({ kind: "meta", width: data.width, height: data.height, interactive: true }); send({ kind: "image", data: Buffer.from(data.png, "base64") }); }, 100);',
  '  } else if (channel === "inspector.open") { result = { url: "http://127.0.0.1:9/x/ui/chii_app.html?ws=127.0.0.1:9/x/ws", via: "cdp" };',
  '    // The Elements panel\'s own arrow, as the hub reports it once the person clicks it.',
  '    setTimeout(() => process.parentPort.postMessage({ event: "inspector.inspectMode", payload: { sessionId: payload.sessionId, on: true } }), 300);',
  '  } else if (channel === "inspector.pick") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n"); if (data.refuse) { process.parentPort.postMessage({ id, ok: false, error: { code: "INSPECTOR_UNAVAILABLE", reason: "Esta página não informa o elemento sob um ponto." } }); return; } if (payload.action === "hover") result = { ok: true, name: "button#entrar", width: 90, height: 30, box: { x: 27, y: 117, w: 135, h: 58.5 } };',
  '  } else if (channel === "device.act" || channel === "device.powerOff") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify({ channel, payload }) + "\\n"); result = channel === "device.act" ? { ok: true } : { sent: true }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function start({ endFirst = false, refuse = false } = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-input-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixtureFile = path.join(dataDir, 'fixture.json'), calls = path.join(dataDir, 'calls.jsonl');
  await writeFile(calls, '');
  await writeFile(fixtureFile, JSON.stringify({ endFirst, refuse, width: WIDTH, height: HEIGHT, png: phonePng().toString('base64'),
    sessions: [{ id: ANDROID, repositoryId: 'banco', state: 'APP_READY', stage: 'dsv', platform: 'android', createdAt: new Date().toISOString(), device: 'Pixel 7 (mobile-runner-36)', screen: 'interactive', emulator: true, readiness: 'APP_LAUNCHED' }] }));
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


const geometry = async page => {
  const screen = page.getByTestId('device-screen');
  await expect(screen).toBeVisible();
  await page.waitForTimeout(600);
  const box = await screen.boundingBox();
  const scale = Math.min(box.width / WIDTH, box.height / HEIGHT);
  const origin = { x: box.x + (box.width - WIDTH * scale) / 2, y: box.y + (box.height - HEIGHT * scale) / 2 };
  return { screen, scale, at: (x, y) => ({ x: origin.x + x * scale, y: origin.y + y * scale }) };
};

test('Seta do painel Elementos: o mouse sobre a tela do aparelho pede o contorno no máximo uma vez por quadro, o clique escolhe o elemento sem tocar no aparelho e desliga o modo', async () => {
  test.setTimeout(90000);
  const runner = await start();
  const { page } = runner;
  try {
    const { screen, at } = await geometry(page);
    await page.getByRole('tab', { name: 'Inspetor' }).click();
    await expect(screen).toHaveAttribute('data-picking', 'true');
    await expect(page.getByRole('button', { name: 'Selecionar' })).toHaveCount(0);
    // Sixty moves in one go: a request per frame at most, never one per move.
    const points = Array.from({ length: 60 }, (_, step) => at(50 + step, 100 + step * 2));
    await screen.evaluate((canvas, list) => { for (const point of list) canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: point.x, clientY: point.y })); }, points);
    await page.waitForTimeout(300);
    const hovers = (await runner.received()).filter(call => call.channel === 'inspector.pick' && call.payload.action === 'hover');
    expect(hovers.length).toBeGreaterThan(0);
    expect(hovers.length).toBeLessThanOrEqual(2);
    expect(hovers.at(-1).payload).toMatchObject({ x: 109, y: 218 });
    // The outline comes from the Runner, over the picture and in its place, not from the next picture of the device.
    const outline = page.getByTestId('element-outline');
    await expect(outline).toBeVisible();
    await expect(outline).toHaveAttribute('data-label', 'button#entrar · 90 × 30');
    const drawn = await outline.boundingBox(), corner = at(27, 117), far = at(162, 175.5);
    expect(Math.abs(drawn.x - corner.x) + Math.abs(drawn.y - corner.y) + Math.abs(drawn.x + drawn.width - far.x) + Math.abs(drawn.y + drawn.height - far.y)).toBeLessThan(6);
    const click = at(80, 160);
    await page.mouse.move(click.x, click.y); await page.mouse.down(); await page.mouse.up();
    await expect(screen).not.toHaveAttribute('data-picking', 'true');
    await expect(outline).toBeHidden();
    await page.waitForTimeout(300);
    const calls = await runner.received();
    const select = calls.find(call => call.channel === 'inspector.pick' && call.payload.action === 'select');
    expect(select.payload).toMatchObject({ x: 80, y: 160 });
    expect(calls.some(call => call.channel === 'device.act')).toBe(false);
    expect(calls.some(call => call.channel === 'inspector.pick' && call.payload.action === 'stop')).toBe(true);
  } finally { await runner.close(); }
});

test('Seta do painel Elementos: página que não informa o elemento sob um ponto mostra o motivo e desliga o modo', async () => {
  test.setTimeout(90000);
  const runner = await start({ refuse: true });
  const { page } = runner;
  try {
    const { screen, at } = await geometry(page);
    await page.getByRole('tab', { name: 'Inspetor' }).click();
    await expect(screen).toHaveAttribute('data-picking', 'true');
    const point = at(100, 200);
    await page.mouse.move(point.x, point.y); await page.mouse.move(point.x + 5, point.y + 5);
    await expect(page.getByText('Esta página não informa o elemento sob um ponto.')).toBeVisible();
    await expect(screen).not.toHaveAttribute('data-picking', 'true');
  } finally { await runner.close(); }
});
