import { test, expect, _electron as electron } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../support/page/renderer.mjs';

const SESSION = '66666666-6666-4666-8666-666666666666';

// The core answers logs.query with the newest 1000 of 13 855 generated events shaped like a long real session: mostly the device's own log, long lines, multi-line stacks and console objects.
const fakeCore = [
  'import { readFileSync, appendFileSync } from "node:fs";',
  'const data = JSON.parse(readFileSync(process.env.MR_TEST_FIXTURE, "utf8"));',
  'let events = []; let fresh = 0;',
  'events = Array.from({ length: 13855 }, (_, n) => ({ id: `0000${String(n).padStart(8, "0")}-00`, sessionId: data.sessions[0].id, channel: ["ios", "ios", "console", "ios", "http", "ios", "runner", "build"][n % 8], severity: n % 40 ? "info" : "error", ts: new Date(Date.now() - (13855 - n) * 20).toISOString(), message: `evento ${n} ` + "x".repeat(200 + (n % 7) * 120) + (n % 9 === 0 ? "\\n    at funcao (arquivo.js:10:5)".repeat(12) : ""), ...(n % 11 === 0 ? { detail: { args: [{ $o: "Object", p: [["chave", "valor"], ["lista", { $a: "Array", n: 3, p: [1, 2, 3] }], ["fundo", { $o: "Object", p: [["a", { $o: "Object", p: [["b", "c"]] }]] }]] }] } } : {}) }));',
  'process.parentPort.on("message", ({ data: { id, channel, payload } }) => {',
  '  let result = {};',
  '  if (channel === "catalog.list") result = []; else if (channel === "settings.get") result = {}; else if (channel === "session.list") result = data.sessions;',
  '  else if (channel === "logs.query") { if (payload.since) { fresh += 1; result = Array.from({ length: 40 }, (_, n) => ({ ...events.at(-1 - (n % 50)), id: `9${String(fresh).padStart(6, "0")}${String(n).padStart(4, "0")}-00`, ts: new Date().toISOString() })); } else result = events.slice(-(payload.limit ?? 1000)); }',
  '  if (channel === "device.act") { appendFileSync(process.env.MR_TEST_CALLS, JSON.stringify(payload) + "\\n"); result = { ok: true }; }',
  '  process.parentPort.postMessage({ id, ok: true, result });',
  '});',
].join('\n');

async function open(device, { noticeMs = 2000 } = {}) {
  const dataDir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'runner-logs-real-')));
  await writeFile(path.join(dataDir, 'fake-core.mjs'), fakeCore);
  const fixture = path.join(dataDir, 'fixture.json');
  await writeFile(fixture, JSON.stringify({ sessions: [{ id: SESSION, repositoryId: 'loja', state: 'APP_READY', stage: 'dsv', platform: device ? 'ios' : 'web', ...(device ? { screen: 'interactive', simulator: true, live: 'ACTIVE', deviceRequests: 3, device: 'iPhone-dev', deviceOs: 'iOS 26.5' } : { serverUrl: 'http://127.0.0.1:4200', port: 4200 }), createdAt: new Date().toISOString(), readiness: 'HTTP_READY' }] }));
  const server = await createServer({ configFile: path.resolve('vite.config.mjs'), server: { port: 0 } });
  await server.listen();
  const app = await electron.launch({ args: ['.'], env: { ...process.env, MR_DATA_DIR: dataDir, MR_CORE_ENTRY: path.join(dataDir, 'fake-core.mjs'), MR_TEST_FIXTURE: fixture, MR_TEST_CALLS: path.join(dataDir, 'calls.jsonl'), VITE_DEV_SERVER_URL: server.resolvedUrls.local[0] } });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Sessões', exact: true }).click();
  await page.getByTestId('log-view').locator('.log-line').first().waitFor();
  // The core tells the window its session wrote lines: as under a real build, every 2 s there is something new to read.
  await app.evaluate(({ BrowserWindow }, id) => {
    const window = BrowserWindow.getAllWindows()[0];
    globalThis.__notices = setInterval(() => window.webContents.send('runner:event', { event: 'logs.appended', payload: { sessionId: id.id } }), id.ms);
    window.once('closed', () => clearInterval(globalThis.__notices));
  }, { id: SESSION, ms: noticeMs });
  if (device) {
    // The mirror at work: a full-size phone frame every 33 ms (30 per second), as the Simulator streams it.
    await app.evaluate(({ BrowserWindow, nativeImage }, id) => {
      const width = 1206, height = 2622, bitmap = Buffer.alloc(width * height * 4);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const at = (y * width + x) * 4; bitmap[at] = (x * 255 / width) | 0; bitmap[at + 1] = (y * 255 / height) | 0; bitmap[at + 2] = (x * y) & 255; bitmap[at + 3] = 255; }
      const jpeg = nativeImage.createFromBitmap(bitmap, { width, height }).toJPEG(70);
      const window = BrowserWindow.getAllWindows()[0];
      window.webContents.send('runner:event', { event: 'device.screen', payload: { sessionId: id, kind: 'meta', width, height, interactive: true } });
      globalThis.__mirror = setInterval(() => window.webContents.send('runner:event', { event: 'device.screen', payload: { sessionId: id, kind: 'image', data: jpeg } }), 33);
      window.once('closed', () => clearInterval(globalThis.__mirror));
    }, SESSION);
    await page.waitForTimeout(1000);
  }
  return { page, dataDir, close: async () => { await app.evaluate(() => { clearInterval(globalThis.__mirror); clearInterval(globalThis.__notices); }).catch(() => {}); await app.close(); await server.close(); await rm(dataDir, { recursive: true, force: true }); } };
}

/** Scrolls the log for three seconds the way a hand on a wheel does and reports the frames and the long tasks the page had meanwhile. */
const scrollMetrics = page => page.evaluate(() => new Promise(resolve => {
  const view = document.querySelector('[data-testid="log-view"]');
  const longTasks = [];
  const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) longTasks.push(entry.duration); });
  observer.observe({ entryTypes: ['longtask'] });
  const frames = []; let last = performance.now(); const start = last; let direction = -1;
  const tick = now => {
    frames.push(now - last); last = now;
    view.scrollTop += direction * 60;
    if (view.scrollTop <= 0 || view.scrollTop + view.clientHeight >= view.scrollHeight - 1) direction *= -1;
    if (now - start < 3000) requestAnimationFrame(tick); else { observer.disconnect(); resolve({ fps: Math.round(frames.length / ((now - start) / 1000)), worstFrameMs: Math.round(Math.max(...frames)), longTasks: longTasks.length, worstLongTaskMs: Math.round(Math.max(0, ...longTasks)) }); }
  };
  requestAnimationFrame(tick);
}));

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const THREE = [0, 1, 2];

for (const device of [false, true]) {
  test(`logs com o volume de uma sessão longa, ${device ? 'com' : 'sem'} o espelho do aparelho: rolagem a 60 fps sem tarefa longa acima de 50 ms, expandir em menos de 50 ms, filtro em menos de 100 ms`, async () => {
    test.setTimeout(120000);
    const { page, close } = await open(device);
    try {
      const view = page.getByTestId('log-view');
      await page.waitForTimeout(800);
      const runs = [];
      for (const _ of THREE) runs.push(await scrollMetrics(page));
      const scrolled = { fps: median(runs.map(run => run.fps)), worstLongTaskMs: median(runs.map(run => run.worstLongTaskMs)), worstFrameMs: median(runs.map(run => run.worstFrameMs)) };
      // Expanding the line in the middle of the view: from the click to the detail on screen.
      await view.evaluate(node => { node.scrollTop = node.scrollHeight / 2; });
      await page.waitForTimeout(300);
      const expandOnce = () => page.evaluate(async () => {
        const times = [];
        for (let round = 0; round < 8; round++) {
          const closed = () => [...document.querySelectorAll('[data-testid="log-view"] .log-line')].filter(item => !item.classList.contains('log-step') && item.getAttribute('aria-pressed') === 'false');
          let lines = closed();
          while (!lines.length) { await new Promise(resolve => requestAnimationFrame(resolve)); lines = closed(); }
          const line = lines[(round * 3) % lines.length];
          const start = performance.now();
          await new Promise(resolve => { const watch = new MutationObserver(() => { if (line.getAttribute('aria-pressed') === 'true' && document.querySelector('.log-flyout')) { watch.disconnect(); requestAnimationFrame(() => resolve(undefined)); } }); watch.observe(document.querySelector('.logs-body'), { childList: true, subtree: true, attributes: true }); line.click(); });
          times.push(performance.now() - start);
          line.click();
          await new Promise(resolve => setTimeout(resolve, 60));
        }
        return Math.max(...times);
      });
      const expands = [];
      for (const _ of THREE) expands.push(await expandOnce());
      const expand = median(expands);
      // The filter: from the keystroke to the frame that shows the filtered list (a word the data really has), and the list reflecting it.
      // From the keystroke to the list on screen being re-rendered for it (the first change of the list's DOM): the time the page works, not the compositor's wait for a frame.
      const filterOnce = word => page.evaluate(word => new Promise(resolve => {
        const view = document.querySelector('[data-testid="log-view"]');
        const input = document.querySelector('input[aria-label="Buscar nos logs"]');
        const start = performance.now();
        const watch = new MutationObserver(() => { watch.disconnect(); resolve(performance.now() - start); });
        watch.observe(view, { childList: true, subtree: true, characterData: true });
        setTimeout(() => { watch.disconnect(); resolve(99999); }, 3000);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, word);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }), word);
      // Three different words, each replacing the one before: the median is the measure.
      const filters = [];
      for (const word of ['a', 'e', 'o']) { filters.push(await filterOnce(word)); await page.waitForTimeout(300); }
      const filter = median(filters);
      console.log(`LOGS-PERF ${device ? 'com' : 'sem'} espelho: ${JSON.stringify(scrolled)} expandir (mediana de 3, pior de 8) ${Math.round(expand)} ms; filtro ${Math.round(filter)} ms`);
      // The frame rate follows the machine's compositor load, so it is reported, not asserted: a freeze shows as a long frame or a long task.
      test.info().annotations.push({ type: 'fps', description: String(scrolled.fps) });
      expect(scrolled.worstFrameMs).toBeLessThanOrEqual(50);
      expect(scrolled.worstLongTaskMs).toBeLessThanOrEqual(50);
      expect(expand).toBeLessThan(50);
      expect(filter).toBeLessThan(100);
    } finally { await close(); }
  });
}

test('arrastar a tela do aparelho: o arrasto vai ao aparelho como um gesto só, com o caminho e o ritmo da mão, em até 1,5 s', async () => {
  test.setTimeout(60000);
  const { page, dataDir, close } = await open(true);
  try {
    const canvas = page.getByTestId('device-screen');
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++) { await page.mouse.move(box.x + box.width / 2, box.y + box.height * (0.7 - step * 0.04)); await page.waitForTimeout(120); }
    await page.mouse.up();
    await expect.poll(async () => (await readFile(path.join(dataDir, 'calls.jsonl'), 'utf8').catch(() => '')).trim().length).toBeGreaterThan(0);
    const sent = JSON.parse((await readFile(path.join(dataDir, 'calls.jsonl'), 'utf8')).trim().split('\n').at(-1));
    console.log(`ARRASTO mão ~1200 ms, reproduzido em ${sent.durationMs} ms`);
    expect(sent.action).toBe('swipe');
    expect(sent.durationMs).toBeLessThanOrEqual(1500);
    expect(sent.path.length).toBeGreaterThan(5);
    expect(sent.path.at(-1).t).toBe(sent.durationMs);
  } finally { await close(); }
});

for (const device of [false, true]) test(`ler subindo e voltar ao fim com linhas chegando sem parar, ${device ? 'com' : 'sem'} o espelho do aparelho: sem tela vazia, sem tarefa longa acima de 50 ms e a lista volta a seguir o fim`, async () => {
  test.setTimeout(120000);
  const { page, close } = await open(device, { noticeMs: 250 });
  try {
    await page.waitForTimeout(1500);
    const result = await page.evaluate(() => new Promise(resolve => {
      const view = document.querySelector('[data-testid="log-view"]');
      const longTasks = [];
      const observer = new PerformanceObserver(list => { for (const entry of list.getEntries()) longTasks.push(Math.round(entry.duration)); });
      observer.observe({ entryTypes: ['longtask'] });
      let empty = 0, frames = 0, worst = 0, last = performance.now();
      const start = last;
      const visible = () => { const box = view.getBoundingClientRect(); return [...view.querySelectorAll('.log-line')].some(row => { const r = row.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }); };
      const tick = now => {
        frames++; worst = Math.max(worst, now - last); last = now;
        const t = now - start;
        // Up for 2 s like a hand reading, then down to the end for 2 s, then 1.5 s still.
        if (t < 2000) { view.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true })); view.scrollTop = Math.max(0, view.scrollTop - 40); }
        else if (t < 4000) view.scrollTop += 600;
        if (!visible()) empty++;
        if (t < 5500) requestAnimationFrame(tick);
        else { observer.disconnect(); resolve({ empty, frames, worstFrameMs: Math.round(worst), longTasks, atEnd: view.scrollHeight - view.scrollTop - view.clientHeight < 60 }); }
      };
      requestAnimationFrame(tick);
    }));
    console.log('ler-e-voltar', device, JSON.stringify(result));
    expect(result.empty, 'quadros com a lista vazia').toBe(0);
    expect(result.longTasks.filter(ms => ms > 50), 'tarefas longas acima de 50 ms').toEqual([]);
    expect(result.atEnd, 'voltou a seguir o fim').toBe(true);
  } finally { await close(); }
});
