import { existsSync } from 'node:fs';
import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';
import { airplaySteps } from '../../../../src/contexts/devices/domain/identity/iphone/airplay-steps.mjs';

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
let nearby = 'none';
const note = body => appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify(body) + '\\n');
const event = (name, payload) => process.parentPort.postMessage({ event: name, payload });
const send = (deviceId, body) => event('device.screen', { deviceId, ...body });
const picture = (id, turned) => { const [width, height] = turned ? data.sizes[id].toReversed() : data.sizes[id]; send(id, { kind: 'meta', width, height, interactive: false }); send(id, { kind: 'image', data: Buffer.from(turned ? data.turned[id] : data.png[id], 'base64') }); };
setInterval(() => {
  if (!existsSync(process.env.MR_TEST_ORDER)) return;
  const order = JSON.parse(readFileSync(process.env.MR_TEST_ORDER, 'utf8')); unlinkSync(process.env.MR_TEST_ORDER);
  if (order.lost) send(order.lost, { kind: 'lost', text: order.text });
  if (order.end) send(order.end, { kind: 'end', reason: 'DEVICE_STREAM_ENDED' });
  if (order.meta) send(order.on, { kind: 'meta', interactive: false, ...order.meta });
  if (order.picture) picture(order.picture, order.turned);
  if (order.guide !== undefined) send(order.on, { kind: 'hint', guide: order.guide });
  if (order.video) { for (const { key, past, data } of order.video) send(order.on, { kind: 'video', key, past, data: new Uint8Array(Buffer.from(data, 'base64')) }); }
  if (order.chosen) event('mirror.chosen', order.chosen);
  if (order.nearby) nearby = order.nearby;
  if (order.found) { Object.assign(data, order.found); if (!order.silent) event('devices.changed', {}); }
  if (order.task) event('window.task', order.task);
}, 50);
process.parentPort.on('message', ({ data: { id, channel, payload } }) => {
  let result = {};
  if (channel === 'catalog.list' || channel === 'session.list' || channel === 'logs.query') result = [];
  else if (channel === 'mirror.phones') { note({ channel, ...payload }); result = { limit: 2, phones: data.phones, saved: data.saved ?? [], computer: data.computer, guide: data.guide }; }
  else if (channel === 'mirror.forget') { note({ channel, ...payload }); data.saved = data.saved.filter(phone => phone.id !== payload.deviceId); }
  else if (channel === 'mirror.expect') note({ channel, ...payload });
  else if (channel === 'devices.nearby') result = { step: nearby };
  else if (channel === 'device.stream') { note({ channel, ...payload }); if (payload.action === 'start') { on.add(payload.deviceId); if (!payload.deviceId.startsWith('espera')) setTimeout(() => picture(payload.deviceId), 80); } else on.delete(payload.deviceId); result = { streaming: payload.action === 'start' }; }
  else if (channel === 'recording.append') { files.set(payload.id, (files.get(payload.id) ?? 0) + payload.bytes.byteLength); if (payload.extension === 'png') appendFileSync(process.env.MR_DATA_DIR + '/shot.png', payload.bytes); }
  else if (channel === 'recording.save') { note({ channel, name: payload.name, extension: payload.extension, bytes: files.get(payload.id), session: payload.sessionId ?? null }); result = { file: '/tmp/recordings/' + payload.name + '.' + payload.extension }; }
  else if (channel === 'task.done') note({ channel, ...payload });
  setTimeout(() => process.parentPort.postMessage({ id, ok: true, result }), channel !== 'mirror.phones' ? 0 : payload.look ? data.searching ?? 0 : data.reading ?? 0);
});`;

const GALAXY = { id: 'galaxy', platform: 'android', name: 'Galaxy S23', connection: 'usb', ready: true };
const PIXEL = { id: 'pixel', platform: 'android', name: 'Pixel 8', connection: 'wifi', ready: true };
const IPHONE = { id: 'iphone', platform: 'ios', name: 'iPhone de Bia', connection: 'usb', ready: true };
const SECOND = { id: 'segundo', platform: 'ios', name: 'iPhone de Caio', connection: 'usb', ready: true };
const LOCKED = { id: 'moto', platform: 'android', name: 'Moto G', connection: 'usb', ready: false, missing: 'Aceite a depuração USB na tela do celular.' };
const RED = [220, 20, 20], BLUE = [20, 20, 220];

async function start(phones) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-mirror-')));
  const file = name => path.join(dataDir, name);
  await writeFile(file('core.mjs'), fakeCore); await writeFile(file('calls.jsonl'), '');
  await writeFile(file('fixture.json'), JSON.stringify({ phones, guide: airplaySteps('Mobile Runner'), sizes: { galaxy: [180, 390], pixel: [200, 400], iphone: [180, 390], segundo: [180, 390], espera: [180, 390] },
    png: { galaxy: png(180, 390, RED), pixel: png(200, 400, BLUE), iphone: png(180, 390, BLUE), segundo: png(180, 390, RED), espera: png(180, 390, RED) }, turned: { galaxy: png(390, 180, RED), pixel: png(400, 200, BLUE) } }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: file('core.mjs'), MR_TEST_FIXTURE: file('fixture.json'), MR_TEST_CALLS: file('calls.jsonl'), MR_TEST_ORDER: file('order.json'), VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  const calls = async channel => (await readFile(file('calls.jsonl'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(call => call.channel === channel);
  return { page, app, calls, shot: () => readFile(file('shot.png')), order: body => writeFile(file('order.json'), JSON.stringify(body)),
    taken: () => expect.poll(() => existsSync(file('order.json'))).toBe(false),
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

test('o iPhone aparece sem chave nem pergunta; o segundo também aparece sozinho, sem mexer no primeiro', async () => {
  test.setTimeout(90000);
  const runner = await start([IPHONE, SECOND]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.locator('.mirror').getByRole('switch')).toHaveCount(0);
    await page.getByRole('button', { name: 'Espelhar iPhone de Bia' }).click();
    await expect(runner.tile('iPhone de Bia')).toContainText('Ao vivo');
    await expect(page.locator('.mirror')).not.toContainText('automatizador');
    await page.getByRole('button', { name: 'Espelhar iPhone de Caio' }).click();
    const second = runner.tile('iPhone de Caio');
    await expect(second).toContainText('Ao vivo');
    await expect(page.locator('.mirror')).not.toContainText('automatizador');
    if (process.env.MR_TEST_PICTURE) await page.screenshot({ path: process.env.MR_TEST_PICTURE });
    await expect(runner.tile('iPhone de Bia')).toContainText('Ao vivo');
  } finally { await runner.close(); }
});

test('sem celular por perto, o que fazer fala de cabo e de Wi-Fi', async () => {
  test.setTimeout(90000);
  const runner = await start([]);
  const { page } = runner;
  try {
    await runner.open();
    const android = page.locator('.mirror-setup .phone-setup').first();
    await expect(android.getByText('Com cabo')).toBeHidden();
    await android.getByText('Preparar um Android').click();
    await expect(android).toContainText('Depuração USB');
    await expect(android).toContainText('Se ele já foi liberado, desbloqueie a tela');
    await runner.order({ nearby: 'allow' });
    await expect(android).toContainText('Só falta liberar este computador');
    await expect(android).toContainText('Sempre permitir');
    await expect(android).not.toContainText('Número da versão');
    await runner.order({ nearby: 'blocked' });
    await expect(android).toContainText('este computador não consegue falar com ele');
    if (process.env.MR_TEST_PICTURE) await page.screenshot({ path: process.env.MR_TEST_PICTURE });
    await expect(android.getByRole('textbox')).toHaveCount(0);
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
    await expect(fallen).toContainText('Reconectando ao celular…');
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

test('trocar de aba por pouco tempo não para a imagem; depois de um minuto ela para, e voltar mostra de novo', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  const last = async () => (await runner.calls('device.stream')).at(-1).action;
  try {
    await page.getByRole('button', { name: 'Espelhamento', exact: true }).click();
    await page.getByRole('button', { name: 'Espelhar Galaxy S23' }).click();
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
    await page.clock.install();
    await page.getByRole('button', { name: 'Projetos', exact: true }).click();
    await expect(runner.tile('Galaxy S23')).toBeHidden();
    // The page notices that the phone left its view on the next painted frame, and only then the minute starts.
    await page.waitForTimeout(300);
    await page.clock.fastForward(50_000);
    expect(await last()).toBe('start');
    await page.clock.fastForward(11_000);
    await expect.poll(last).toBe('stop');
    await page.getByRole('button', { name: 'Espelhamento', exact: true }).click();
    await expect.poll(last).toBe('start');
    await expect(runner.tile('Galaxy S23')).toContainText('Ao vivo');
  } finally { await runner.close(); }
});

test('Procurar de novo pede uma procura de verdade no Wi-Fi', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  try {
    await page.getByRole('button', { name: 'Espelhamento', exact: true }).click();
    await page.getByRole('button', { name: 'Procurar de novo' }).click();
    await expect.poll(async () => (await runner.calls('mirror.phones')).some(call => call.look === true)).toBe(true);
    await expect(page.getByRole('button', { name: 'Procurar de novo' })).toBeEnabled();
  } finally { await runner.close(); }
});

test('Procurar de novo mostra na hora o que já está aqui, sem esperar a procura terminar', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.getByRole('button', { name: 'Espelhar Galaxy S23' })).toBeVisible();
    await runner.order({ found: { searching: 4000, phones: [GALAXY, PIXEL] }, silent: true });
    await runner.taken();
    await page.getByRole('button', { name: 'Procurar de novo' }).click();
    await expect(page.getByRole('button', { name: 'Espelhar Pixel 8' })).toBeVisible({ timeout: 1500 });
    await expect(page.getByRole('button', { name: 'Procurando…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Procurar de novo' })).toBeEnabled({ timeout: 8000 });
  } finally { await runner.close(); }
});

test('o celular que sai da rede sem ninguém avisar vai para Salvos sozinho, em segundos', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.getByRole('button', { name: 'Espelhar Galaxy S23' })).toBeVisible();
    await runner.order({ found: { phones: [], saved: [{ id: 'galaxy', platform: 'android', name: 'Galaxy S23' }] }, silent: true });
    await expect(page.getByRole('button', { name: 'Espelhar Galaxy S23' })).toHaveCount(0, { timeout: 5000 });
    await expect(page.getByRole('region', { name: 'Salvos' })).toContainText('Galaxy S23');
  } finally { await runner.close(); }
});

test('o celular que saiu muda para Salvos uma vez só, mesmo com a leitura demorada e avisos no meio', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.getByRole('button', { name: 'Espelhar Galaxy S23' })).toBeVisible();
    await page.evaluate(() => {
      const place = () => document.querySelector('.mirror-phones')?.textContent.includes('Galaxy S23') ? 'lista' : document.querySelector('.mirror-saved') ? 'salvos' : 'nenhum';
      globalThis.places = [place()];
      new MutationObserver(() => { if (globalThis.places.at(-1) !== place()) globalThis.places.push(place()); }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    const gone = { reading: 1200, phones: [], saved: [{ id: 'galaxy', platform: 'android', name: 'Galaxy S23' }] };
    for (let i = 0; i < 12; i++) { await runner.order({ found: gone, silent: i % 3 !== 0 }); await page.waitForTimeout(900); }
    expect(await page.evaluate(() => globalThis.places)).toEqual(['lista', 'salvos']);
  } finally { await runner.close(); }
});

test('o celular fora de alcance fica em Salvos sem aviso, volta sozinho quando aparece, e Esquecer o tira', async () => {
  const runner = await start([GALAXY]);
  const { page } = runner;
  const kept = [{ id: 'galaxy', platform: 'android', name: 'Galaxy S23' }, { id: 'iphone', platform: 'ios', name: 'iPhone de Bia' }];
  const saved = page.getByRole('region', { name: 'Salvos' }), ready = page.getByRole('button', { name: 'Espelhar Galaxy S23' });
  try {
    await runner.open();
    await expect(ready).toBeVisible();
    await expect(saved).toHaveCount(0);
    await runner.order({ found: { phones: [], saved: kept } });
    await expect(saved).toContainText('iPhone de Bia');
    // Leaving for a moment does not take it out of the list: it goes to the saved ones only after it stays away.
    await expect(ready).toBeVisible();
    await expect(ready).toHaveCount(0, { timeout: 3000 });
    await expect(saved.getByRole('listitem')).toHaveCount(2);
    await expect(page.locator('.mirror-add [data-missing]')).toHaveCount(0);
    await expect(saved.getByText('Ele volta para a lista sozinho.').first()).toBeHidden();
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-salvos.png` });
    await saved.getByText('Galaxy S23').click();
    await expect(saved.getByText('Ele volta para a lista sozinho.').first()).toBeVisible();
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-salvos-aberto.png` });
    await runner.order({ found: { phones: [GALAXY], saved: kept.slice(1) } });
    await expect(ready).toBeVisible();
    await expect(saved.getByRole('listitem')).toHaveCount(1);
    await saved.getByText('iPhone de Bia').click();
    await saved.getByRole('button', { name: 'Esquecer iPhone de Bia' }).click();
    await expect(saved).toHaveCount(0);
    expect(await runner.calls('mirror.forget')).toEqual([{ channel: 'mirror.forget', deviceId: 'iphone' }]);
  } finally { await runner.close(); }
});

test('problema deste computador é dito uma vez, e não em cada celular', async () => {
  const runner = await start([]);
  const { page } = runner;
  try {
    await runner.open();
    await runner.order({ found: { computer: 'offline', saved: [{ id: 'galaxy', platform: 'android', name: 'Galaxy S23' }, { id: 'iphone', platform: 'ios', name: 'iPhone de Bia' }] } });
    await expect(page.getByText('Este computador está sem rede local.')).toHaveCount(1);
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-sem-rede.png` });
    await runner.order({ found: { computer: 'blocked' } });
    await expect(page.getByText('Este computador não consegue falar com um celular que está na rede.')).toHaveCount(1);
  } finally { await runner.close(); }
});

test('o agente abre a página e faz o mesmo que os botões', async () => {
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

/** Six pictures as a phone sends them, three red and three blue, that do not say they come in order. */
async function redToBlue() {
  const bytes = await readFile('tests/fixtures/screen/vermelho-azul.h264'), marks = [];
  for (let at = 0; at < bytes.length - 4; at++) if (!bytes[at] && !bytes[at + 1] && !bytes[at + 2] && bytes[at + 3] === 1) marks.push(at);
  const units = marks.map((from, at) => bytes.subarray(from, marks[at + 1])), pictures = [];
  let before = [];
  for (const unit of units) {
    const type = unit[4] & 31;
    if (type === 5 || type === 1) { pictures.push({ key: type === 5, data: Buffer.concat([...before, unit]).toString('base64') }); before = []; } else before.push(unit);
  }
  return pictures;
}

/** The color in the middle of what the screen shows. */
const middle = canvas => canvas.evaluate(node => { const at = new OffscreenCanvas(1, 1).getContext('2d'); at.drawImage(node, node.width / 2, node.height / 2, 1, 1, 0, 0, 1, 1); const [red, , blue] = at.getImageData(0, 0, 1, 1).data; return red > blue ? 'vermelho' : 'azul'; });

test('sem cabo, o iPhone é esperado sem botão; escolhido nele, a tela entra sozinha, e o X só a traz de volta com clique', async () => {
  test.setTimeout(90000);
  const runner = await start([{ ...IPHONE, id: 'espera', connection: 'wifi' }, GALAXY]);
  const { page } = runner;
  try {
    await runner.open();
    const list = page.locator('.mirror-add'), tile = runner.tile('iPhone de Bia'), button = page.getByRole('button', { name: 'Espelhar iPhone de Bia' });
    await expect(list).toContainText('abre pelo Espelhar Tela do iPhone');
    await expect(button).toHaveCount(0);
    // The steps are a help to open, never the first thing asked of who came for another phone.
    await expect(list.getByText('Toque em Espelhar Tela.')).toBeHidden();
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-fechada.png` });
    await list.getByText('Ver o iPhone sem cabo').click();
    await expect(list.locator('details[open]').getByRole('listitem')).toHaveText(['No iPhone, abra a Central de Controle.', 'Toque em Espelhar Tela.', 'Escolha Mobile Runner.']);
    await expect.poll(async () => (await runner.calls('mirror.expect')).at(-1)?.on).toBe(true);
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-lista.png` });
    await runner.order({ chosen: { deviceId: 'espera', on: true } });
    await expect(tile).toBeVisible();
    const pictures = await redToBlue();
    await expect.poll(async () => (await runner.calls('device.stream')).length).toBe(1);
    await runner.order({ on: 'espera', guide: null, video: pictures.map((picture, at) => ({ ...picture, past: at < pictures.length - 1 })) });
    await expect(tile).toContainText('Ao vivo');
    await expect.poll(() => middle(tile.locator('canvas'))).toEqual('azul');
    await expect(page.getByTestId('live-guide')).toHaveCount(0);
    await runner.order({ on: 'espera', guide: airplaySteps('Mobile Runner') });
    await expect(tile).toContainText('Esperando o iPhone');
    await expect(tile.getByRole('listitem')).toHaveCount(3);
    // The cable plugged in brings the picture with no word from the phone: the steps leave with it.
    await runner.order({ picture: 'espera' });
    await expect(tile).toContainText('Ao vivo');
    await expect(tile.getByRole('listitem')).toHaveCount(0);
    if (process.env.MR_SHOT) await page.screenshot({ path: `${process.env.MR_SHOT}-saiu.png` });
    await tile.getByRole('button', { name: 'Remover' }).click();
    await runner.order({ chosen: { deviceId: 'espera', on: true } });
    await expect(button).toBeVisible();
    await expect(tile).toHaveCount(0);
    await button.click();
    await expect(tile).toBeVisible();
    await tile.getByRole('button', { name: 'Remover' }).click();
    await runner.order({ chosen: { deviceId: 'espera', on: false } });
    await expect(button).toHaveCount(0);
  } finally { await runner.close(); }
});

/** The colors of two points of what the screen shows, as shares of it. */
const colors = (canvas, points) => canvas.evaluate((node, wanted) => wanted.map(([x, y]) => { const at = new OffscreenCanvas(1, 1).getContext('2d'); at.drawImage(node, Math.floor(node.width * x), Math.floor(node.height * y), 1, 1, 0, 0, 1, 1); const [red, green, blue] = at.getImageData(0, 0, 1, 1).data; return red + green + blue < 60 ? 'preto' : red > blue ? 'vermelho' : 'azul'; }), points);

test('o iPhone que oferece a própria tela abre com um clique, sem cabo e sem passos, inteiro e na posição em que está', async () => {
  test.setTimeout(60000);
  const runner = await start([{ ...IPHONE, id: 'espera', connection: 'wifi', direct: true }]);
  const { page } = runner;
  try {
    await runner.open();
    await expect(page.locator('.mirror-add')).not.toContainText('Espelhar Tela');
    await page.getByRole('button', { name: 'Espelhar iPhone de Bia' }).click();
    const tile = runner.tile('iPhone de Bia'), canvas = tile.locator('canvas');
    await expect.poll(async () => (await runner.calls('device.stream')).length).toBe(1);
    const video = [{ key: true, data: (await readFile('tests/fixtures/screen/iphone-em-pe.hevc')).toString('base64') }];
    await runner.order({ on: 'espera', meta: { width: 160, height: 320, cut: { width: 160, height: 320, turn: 0 } }, video });
    await expect(tile).toContainText('Ao vivo');
    await expect.poll(() => canvas.evaluate(node => [node.width, node.height])).toEqual([160, 320]);
    expect(await colors(canvas, [[0.5, 0.1], [0.95, 0.95]])).toEqual(['vermelho', 'azul']);
    await runner.order({ on: 'espera', meta: { width: 320, height: 160, cut: { width: 160, height: 320, turn: 90 } }, video });
    await expect.poll(() => canvas.evaluate(node => [node.width, node.height])).toEqual([320, 160]);
    expect(await colors(canvas, [[0.9, 0.5], [0.1, 0.5]])).toEqual(['vermelho', 'azul']);
  } finally { await runner.close(); }
});
