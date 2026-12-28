import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fixture } from '../../support/core/helpers.mjs';
import { createWdaManager } from '../../../src/contexts/devices/infrastructure/ios/agent/lifecycle/wda-manager.mjs';
import { createIosNative, withNativeGestures } from '../../../src/contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { createSimctlOps } from '../../../src/contexts/devices/infrastructure/ios/simulator/operations/ops-simctl.mjs';
import { createCdpPage } from '../../../src/contexts/devices/infrastructure/web/page/cdp-page.mjs';
import { createDeviceControl } from '../../../src/contexts/devices/application/session/control/device-control.mjs';
import { startIosObserver } from '../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector.mjs';
import { openSimulatorSocket } from '../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector-socket.mjs';
import { resolveBinary } from '../../../src/shared/process/execution/binary/resolve-binary.mjs';

const exec = promisify(execFile);
const SAFARI = 'com.apple.mobilesafari';
const PAGE = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>mr-proof</title><body style="font:20px sans-serif">
<p id=out>nada ainda</p><x-card></x-card><input id=field aria-label="Campo de prova" style="font-size:20px;width:80%">
<script>customElements.define('x-card', class extends HTMLElement { constructor(){ super(); const root = this.attachShadow({mode:'open'});
root.innerHTML='<button style="font-size:24px;padding:20px">Tocar na sombra</button>'; root.querySelector('button').onclick = () => { document.getElementById('out').textContent = 'tocado na sombra'; }; } });</script>`;

const until = async (check, ms = 20000) => { const end = Date.now() + ms; for (;;) { const value = await check(); if (value) return value; if (Date.now() > end) return value; await new Promise(resolve => setTimeout(resolve, 400)); } };
const refOf = (text, role, name) => text.match(new RegExp(`\\[(e\\d+)\\] ${role} "${name}`))?.[1];

// Opt-in: a booted iOS Simulator (MR_E2E_IOS_SIMULATOR=<udid>), Xcode and network access to registry.npmjs.org. The first run builds WebDriverAgent (minutes);
// MR_E2E_WDA_ROOT (a folder inside MR_DATA_DIR) keeps that build between runs. The page is read in Safari, whose Web Inspector lists every tab: run it on a Simulator
// whose Safari has a single tab (a freshly created or erased one that only this test has used).
test('Simulador do iOS de verdade: WDA compilado e aberto pelo Runner, árvore, toque, digitação com acento, WebView por shadow DOM e operações do simctl', { timeout: 1800000 }, async t => {
  const udid = process.env.MR_E2E_IOS_SIMULATOR;
  if (!udid) { t.skip('MR_E2E_IOS_SIMULATOR não definido'); return; }
  const xcrun = await resolveBinary('xcrun', { extraDirs: ['/usr/bin'] });
  const simctl = async (verb, args, timeout = 30000) => (await exec(xcrun, ['simctl', verb, udid, ...args], { timeout })).stdout;
  assert.match((await exec(xcrun, ['simctl', 'list', 'devices', 'booted'])).stdout, new RegExp(udid), 'o Simulador de MR_E2E_IOS_SIMULATOR precisa estar ligado');
  const root = await fixture(t);
  const wda = createWdaManager({ udid, root: process.env.MR_E2E_WDA_ROOT ?? path.join(root, 'wda') });
  t.after(() => wda.stop());

  const server = http.createServer((_request, response) => { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(PAGE); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const { port } = server.address();

  const events = [];
  let observer;
  const reader = createCdpPage({ command: (method, params) => { const page = observer?.page(); return page ? page.command(method, params) : Promise.reject(new Error('sem página')); } });
  const native = createIosNative({ wda, web: reader });
  const control = createDeviceControl({ native, web: withNativeGestures(reader, native), operations: createSimctlOps({ simctl, appId: SAFARI }), platform: 'ios' });

  await simctl('launch', ['com.apple.Preferences']);
  let seen = await until(async () => { const view = await control.observe().catch(() => null); return view?.text.includes('Geral') ? view : null; }, 600000);
  assert.ok(seen, 'o agente compilou, abriu e leu a tela de Ajustes');
  assert.match(seen.text, /^obs \d+ · ios · 1206x2622/);
  const before = seen.text;
  const done = await control.send('tap', { ref: refOf(seen.text, 'button', 'Geral') });
  assert.equal(done.ok, true);
  assert.ok(await until(async () => (await control.observe()).text !== before, 10000), 'a tela mudou depois do toque');
  await control.send('press', { key: 'home' });

  await simctl('launch', [SAFARI]);
  // `localhost`, not 127.0.0.1: Safari upgrades an IP address to https and shows a privacy warning.
  await simctl('openurl', [`http://localhost:${port}/`]);
  // Safari swaps its web process when it navigates, so the inspector attaches once the page is on screen (the native tree shows its text), as an app's WebView is when a session starts.
  assert.ok(await until(async () => (await control.observe({ source: ['native'] }).catch(() => ({ text: '' }))).text.includes('Tocar na sombra'), 60000), 'a página apareceu na tela');
  const tip = refOf((await control.observe({ source: ['native'] })).text, 'button', 'Fechar');
  if (tip) await control.send('tap', { ref: tip });
  observer = startIosObserver({ openSocket: () => openSimulatorSocket(async (file, args) => (await exec(file, args)).stdout), bundleId: SAFARI, record: batch => events.push(...batch), pollMs: 500 });
  t.after(() => observer.stop());
  seen = await until(async () => { const view = await control.observe().catch(() => null); return /"Tocar na sombra" [^\n]* web(\s|$)/.test(view?.text ?? '') ? view : null; }, 60000);
  assert.ok(seen, `a página foi lida pelo WebKit e entrou na árvore nativa: ${await reader.observe().then(() => 'a leitura direta funciona', error => `${error.code} ${error.message}`)}\n${(await control.observe()).text.slice(0, 600)}`);
  assert.match(seen.text, /webview[^\n]*native\n\s+.*"Tocar na sombra" .* web/s);
  await control.send('tap', { ref: refOf(seen.text, 'button', 'Tocar na sombra') });
  assert.ok(await until(async () => (await control.observe()).text.includes('tocado na sombra'), 10000), 'o toque nativo no lugar do botão (dentro do shadow DOM) disparou o clique da página');

  const field = refOf((await control.observe()).text, 'textbox', 'Campo de prova');
  await control.send('type', { ref: field, text: 'Olá ação 日本 😀' });
  assert.ok(await until(async () => (await control.observe()).text.includes('Olá ação 日本 😀'), 10000), 'o texto com acento, ideograma e emoji chegou ao campo da página');
  await control.send('clear', { ref: refOf((await control.observe()).text, 'textbox', 'Campo de prova') });
  assert.ok(await until(async () => !(await control.observe()).text.includes('Olá ação'), 10000), 'o campo foi limpo');

  await control.operate('environment', 'content_size', { params: { size: 'extra-large' } });
  assert.equal((await simctl('ui', ['content_size'])).trim(), 'extra-large');
  await control.operate('environment', 'content_size', { params: { size: 'large' } });
  await control.operate('system', 'status_bar', { params: { time: '9:41' } });
  assert.match(await simctl('status_bar', ['list']), /09:41/);
  await control.operate('system', 'status_bar_clear', {});
  await control.operate('location', 'set', { params: { latitude: -23.55, longitude: -46.63 } });
  await control.operate('location', 'clear', {});
  assert.equal((await control.operate('app', 'state', { params: { app: SAFARI } })).resultado.running, true);
  await control.operate('app', 'terminate', { params: { app: SAFARI } });
  assert.equal((await control.operate('app', 'state', { params: { app: SAFARI } })).resultado.running, false);
});
