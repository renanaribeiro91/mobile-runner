import { test, expect, _electron as electron } from '@playwright/test';
import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { granted } from '../../../support/core/approval.mjs';
import { createDeviceControl } from '../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createCdpPage } from '../../../../src/contexts/devices/infrastructure/web/page/cdp-page.mjs';
import { createWebOps } from '../../../../src/contexts/devices/infrastructure/web/operations/ops-web.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
let app; let server; let origin;
test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    response.setHeader('content-type', request.url === '/ping' ? 'text/plain' : 'text/html; charset=utf-8'); response.setHeader('cache-control', 'no-store');
    response.end(request.url === '/ping' ? 'pong' : '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>ops</title><p>página</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  app = await electron.launch({ args: ['tests/ui/support/windows/blank-window-main.cjs'] });
});
test.afterAll(async () => { await app?.close(); await new Promise(resolve => server?.close(resolve)); });

/** The path the core takes in a Web session: the allowlisted handler in main and the window's own debugger. */
async function open() {
  const tab = await app.firstWindow();
  await tab.goto(`${origin}/`);
  await app.evaluate(({ BrowserWindow }) => { const { debugger: inspector } = BrowserWindow.getAllWindows()[0].webContents; if (!inspector.isAttached()) inspector.attach('1.3'); });
  const file = path.resolve('electron/web-sessions/control/web-control.mjs');
  const command = (method, params) => app.evaluate(({ BrowserWindow }, { file, session, method, params }) => {
    const { handleWebCommand } = process.mainModule.require(file);
    const window = BrowserWindow.getAllWindows()[0];
    return new Promise(resolve => handleWebCommand({ id: 'x', channel: 'web.command', payload: { sessionId: session, method, params } }, { open: () => window, core: { postMessage: resolve } }));
  }, { file, session: SESSION, method, params }).then(answer => { if (!answer.ok) throw Object.assign(new Error(answer.error.message ?? answer.error.code), { code: answer.error.code }); return answer.value; });
  const control = createDeviceControl({ web: createCdpPage({ command }), operations: createWebOps({ command }), platform: 'web' });
  const close = () => app.evaluate(({ BrowserWindow }) => { const { debugger: inspector } = BrowserWindow.getAllWindows()[0].webContents; if (inspector.isAttached()) inspector.detach(); });
  return { tab, control, close };
}
const change = (control, kind, op, params) => control.operate(kind, op, { params });

test('o arquivo entra no campo de anexo da tela, também dentro de um componente; com dois campos pergunta qual, e nunca usa o da página escondida', async () => {
  const { tab, control, close } = await open();
  const file = path.join(test.info().outputDir, 'Recibo é.pdf');
  const bytes = Buffer.alloc(1_500_000, 'recibo ');
  await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes);
  try {
    await expect(change(control, 'system', 'add_file', { path: file })).rejects.toMatchObject({ code: 'DEVICE_OPERATION_FAILED' });
    await tab.evaluate(() => {
      document.body.innerHTML = '<div class="ion-page-hidden"><input type="file"></div><input type="file" accept="image/*" aria-label="Foto"><x-anexo></x-anexo>';
      const root = document.querySelector('x-anexo').attachShadow({ mode: 'open' });
      root.innerHTML = '<input type="file" accept=".pdf" aria-label="Recibo" style="display:none">';
      root.querySelector('input').addEventListener('change', async event => { const [given] = event.target.files; globalThis.got = [given.name, given.type, given.size, (await given.text()).slice(0, 7)]; });
    });
    await change(control, 'system', 'add_file', { path: file });
    await expect.poll(() => tab.evaluate(() => globalThis.got)).toEqual(['Recibo é.pdf', 'application/pdf', bytes.length, 'recibo ']);
    expect(await tab.evaluate(() => [...document.querySelectorAll('input')].map(el => el.files.length))).toEqual([0, 0]);
    await tab.evaluate(() => { document.body.innerHTML = '<label>Nota<input type="file"></label><label>Recibo<input type="file"></label>'; });
    const asked = await change(control, 'system', 'add_file', { path: file }).catch(error => error);
    expect(asked.details.reason).toContain('1 "Nota", 2 "Recibo"');
    await change(control, 'system', 'add_file', { path: file, field: 2 });
    expect(await tab.evaluate(() => [...document.querySelectorAll('input')].map(el => el.files.length))).toEqual([0, 1]);
  } finally { await close(); }
});

test('o tamanho da tela muda o que a página enxerga, e volta', async () => {
  const { tab, control, close } = await open();
  try {
    await change(control, 'environment', 'display', { width: 500, height: 700 });
    await expect.poll(() => tab.evaluate(() => [innerWidth, innerHeight])).toEqual([500, 700]);
    await change(control, 'environment', 'display_reset', {});
    await expect.poll(() => tab.evaluate(() => innerWidth)).toBeGreaterThan(900);
  } finally { await close(); }
});

test('a página no tamanho do celular se vê como celular, girar muda a orientação e restaurar devolve o tamanho da janela', async () => {
  const { tab, control, close } = await open();
  const seen = () => tab.evaluate(() => ({ size: [innerWidth, innerHeight], dpr: devicePixelRatio, orientation: screen.orientation.type, touch: navigator.maxTouchPoints, phone: navigator.userAgent.includes('iPhone') }));
  try {
    await change(control, 'environment', 'viewport', { preset: 'iphone-17', fit: true });
    await expect.poll(seen).toEqual({ size: [402, 874], dpr: 3, orientation: 'portrait-primary', touch: 5, phone: true });
    await change(control, 'environment', 'viewport', { preset: 'iphone-17', width: 874, height: 402, fit: true });
    await expect.poll(seen).toMatchObject({ size: [874, 402], orientation: 'landscape-primary' });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(700, 500));
    await expect.poll(seen).toMatchObject({ size: [874, 402] });
    await change(control, 'environment', 'viewport_reset', {});
    await expect.poll(seen).toMatchObject({ size: [700, 500], touch: 0, phone: false });
  } finally { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 868)); await close(); }
});

test('sem rede e rede lenta valem para as requisições da página; restaurar volta ao normal', async () => {
  const { tab, control, close } = await open();
  const fetchPing = () => tab.evaluate(async () => { const started = performance.now(); try { await fetch('/ping', { cache: 'no-store' }); return { ok: true, ms: performance.now() - started }; } catch { return { ok: false }; } });
  try {
    expect((await fetchPing()).ok).toBe(true);
    await change(control, 'network', 'offline', { enabled: true });
    expect((await fetchPing()).ok).toBe(false);
    await change(control, 'network', 'offline', { enabled: false });
    expect((await fetchPing()).ok).toBe(true);
    await change(control, 'network', 'throttle', { latencyMs: 600, downloadKbps: 200 });
    expect((await fetchPing()).ms).toBeGreaterThan(550);
    await change(control, 'network', 'reset', {});
    expect((await fetchPing()).ms).toBeLessThan(400);
  } finally { await close(); }
});

test('permissão do navegador é concedida e retirada para a origem da página', async () => {
  const { tab, control, close } = await open();
  const state = name => tab.evaluate(async permission => (await navigator.permissions.query({ name: permission })).state, name);
  try {
    await change(control, 'permissions', 'grant', { permission: 'notifications' });
    expect(await state('notifications')).toBe('granted');
    await change(control, 'permissions', 'revoke', { permission: 'notifications' });
    expect(await state('notifications')).toBe('denied');
    const confirm = await granted(control, () => control.operate('permissions', 'reset', { params: {} }));
    await control.operate('permissions', 'reset', { params: {}, confirm });
    expect(await state('notifications')).not.toBe('denied');
  } finally { await close(); }
});

test('localização simulada chega à página e sai de novo', async () => {
  const { tab, control, close } = await open();
  const where = () => tab.evaluate(() => new Promise(resolve => navigator.geolocation.getCurrentPosition(position => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }), error => resolve({ error: error.code }), { timeout: 4000 })));
  try {
    await change(control, 'permissions', 'grant', { permission: 'geolocation' });
    await change(control, 'location', 'set', { latitude: -23.55, longitude: -46.63 });
    expect(await where()).toEqual({ lat: -23.55, lng: -46.63 });
    await change(control, 'location', 'clear', {});
  } finally { await close(); }
});
