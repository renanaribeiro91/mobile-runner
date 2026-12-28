import { test, expect, _electron as electron } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { findElementAt } from '../../../src/contexts/observation/application/inspector/elements/element-at.mjs';

// The iPhone's agent is chobitsu running in the page. Here the real one answers what the Runner sends to find and pick an element, in a real Chromium page.
const chobitsu = readFileSync(path.resolve('node_modules/chobitsu/dist/chobitsu.js'), 'utf8');
const apps = [];
test.afterEach(async () => { while (apps.length) await apps.pop().close(); });

test('iPhone: o agente real diz o elemento sob o ponto da imagem e o clique entrega o nó ao painel pelo modo de inspeção dele', async () => {
  const app = await electron.launch({ args: [path.resolve('tests/ui/support/windows/blank-window-main.cjs')] });
  apps.push(app);
  const page = await app.firstWindow();
  await page.route('http://agente.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"><div id="alvo" style="position:absolute;left:40px;top:60px;width:120px;height:80px;background:#ccc">oi</div></body>' }));
  await page.goto('http://agente.test/');
  await page.evaluate(`(function () { var define = undefined, module = { exports: {} }, exports = module.exports; ${chobitsu}\n window.chobitsu = module.exports; window.__answers = {}; window.chobitsu.setOnMessage(function (text) { var m = JSON.parse(text); if (m.id) window.__answers[m.id] = m; }); })()`);
  const ask = (id, method, params) => page.evaluate(async ([id, method, params]) => { window.chobitsu.sendRawMessage(JSON.stringify({ id, method, params })); for (let i = 0; i < 50 && !window.__answers[id]; i++) await new Promise(resolve => setTimeout(resolve, 20)); return window.__answers[id]; }, [id, method, params]);

  expect((await ask(1, 'DOM.enable')).error).toBeUndefined();
  expect((await ask(2, 'Overlay.enable')).error).toBeUndefined();
  // The picture is three times the page, as on an iPhone: the point goes in and the outline comes back in its pixels, in one trip.
  let trips = 0;
  const link = { subscribe: () => () => {}, command: async (method, params) => { trips++; return (await ask(3, method, params)).result; } };
  const side = await page.evaluate(() => ({ width: Math.min(screen.width, screen.height) * 3, height: Math.max(screen.width, screen.height) * 3 }));
  const found = await findElementAt(link, { x: 240, y: 300, ...side });
  expect(found).toMatchObject({ at: { x: 80, y: 100 }, name: 'div#alvo', width: 120, height: 80, box: { x: 120, y: 180, w: 360, h: 240 } });
  expect(trips).toBe(1);
  // Picking: the agent's own inspect mode names the node on the click, after sending it with the way to it.
  await page.evaluate(() => { window.__events = []; window.chobitsu.setOnMessage(text => { const m = JSON.parse(text); if (m.id) window.__answers[m.id] = m; else window.__events.push(m); }); });
  expect((await ask(5, 'Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: {} })).error).toBeUndefined();
  const clicked = await ask(8, 'Runtime.evaluate', { returnByValue: true, expression: `(function () { var root = document.documentElement, at = { clientX: 80, clientY: 100, bubbles: true, cancelable: true }; ['mousemove', 'click'].forEach(function (type) { root.dispatchEvent(new MouseEvent(type, at)); }); return true; })()` });
  expect(clicked.result.result.value).toBe(true);
  const requested = await page.evaluate(() => window.__events.find(event => event.method === 'Overlay.inspectNodeRequested'));
  expect(requested.params.backendNodeId).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__events.some(event => event.method === 'DOM.setChildNodes'))).toBe(true);
  expect((await ask(9, 'Overlay.setInspectMode', { mode: 'none', highlightConfig: {} })).error).toBeUndefined();
});
