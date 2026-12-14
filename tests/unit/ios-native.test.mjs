import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fakeWda } from '../fake-wda.mjs';
import { createWdaClient } from '../../src/infrastructure/control/wda-client.mjs';
import { createIosNative, withNativeGestures } from '../../src/infrastructure/control/ios-native.mjs';
import { createDeviceControl } from '../../src/application/device-control.mjs';

const noSleep = async () => {};
const refOf = (text, role, name) => text.match(new RegExp(`\\[(e\\d+)\\] ${role} "${name}"`))[1];

async function device(t, options = {}) {
  const wda = await fakeWda(options); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  const manager = { ready: async () => client, state: () => 'ready', reason: () => '', warm() {} };
  const native = createIosNative({ wda: manager, sleep: noSleep, ...options.deps });
  return { wda, native, control: createDeviceControl({ native, platform: 'ios', sleep: noSleep }) };
}

test('observar: a árvore do WDA real vira nós em pixels com refs; tocar vai ao WDA em pontos (pixels / escala)', async t => {
  const { control, wda } = await device(t);
  const seen = await control.observe();
  assert.match(seen.text, /^obs 1 · ios · 1206x2622 · /);
  assert.match(seen.text, /\[e\d+\] button "Geral" 48,1194 1110x159 native/);
  const done = await control.send('tap', { ref: refOf(seen.text, 'button', 'Geral') });
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/wda/tap', body: { x: 201, y: 424.67 } });
  assert.equal(done.resumo, 'Tocou em "Geral"');
});

test('tocar por coordenada da captura (pixels) também chega em pontos', async t => {
  const { control, wda } = await device(t);
  await control.send('tap', { at: { x: 600, y: 1800 } });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 200, y: 600 });
});

test('digitar com acento, ideograma e emoji vai inteiro pelo teclado; sem ref escreve onde o teclado está', async t => {
  const { control, wda } = await device(t, { source: 'source-safari-typing.json' });
  const seen = await control.observe();
  await control.send('type', { ref: refOf(seen.text, 'textbox', 'Endereço'), text: 'Olá ação 日本 😀' });
  const paths = wda.state.calls.map(call => call.path);
  assert.deepEqual(paths.filter(path => path !== '/source'), ['/wda/tap', '/wda/keys'], 'toca no campo para abrir o teclado e digita');
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['Olá ação 日本 😀'] });
  await control.send('type', { text: 'só texto' });
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['só texto'] });
});

test('limpar foca o campo e esvazia o que está com o teclado; apagar e enter são teclas digitadas', async t => {
  const { control, wda } = await device(t, { source: 'source-safari-typing.json' });
  const seen = await control.observe();
  await control.send('clear', { ref: refOf(seen.text, 'textbox', 'Endereço') });
  assert.deepEqual(wda.state.calls.slice(-3).map(call => call.path), ['/wda/tap', '/element/active', '/element/F1/clear']);
  await control.send('press', { key: 'delete' });
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['\b'] });
  await control.send('press', { key: 'enter' });
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['\n'] });
});

test('rolar, deslizar e arrastar: o dedo vai do ponto certo ao ponto certo, em pontos; rolar para baixo é o dedo subindo', async t => {
  const { control, wda } = await device(t);
  await control.send('scroll', { direction: 'down', amount: 0.5 });
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/wda/dragfromtoforduration', body: { fromX: 201, fromY: 655.67, toX: 201, toY: 218.67, duration: 0 } });
  await control.send('swipe', { direction: 'left', amount: 0.5 });
  assert.deepEqual(wda.state.calls.at(-1).body, { fromX: 301.67, fromY: 437, toX: 100.67, toY: 437, duration: 0 });
  await control.send('drag', { at: { x: 300, y: 600 }, to: { x: 300, y: 1200 } });
  assert.deepEqual(wda.state.calls.at(-1).body, { fromX: 100, fromY: 200, toX: 100, toY: 400, duration: 0.6 });
  await control.send('long_press', { at: { x: 300, y: 600 }, durationMs: 1500 });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 100, y: 200, duration: 1.5 });
});

test('início é apertado; voltar, apps e volume dizem por que não existem; o que o WDA não tem não vira palpite', async t => {
  const { control, wda } = await device(t);
  await control.send('press', { key: 'home' });
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/wda/pressButton', body: { name: 'home' } });
  await assert.rejects(control.send('press', { key: 'back' }), error => error.code === 'OPERATION_UNSUPPORTED' && /não tem botão Voltar/.test(error.details.reason));
  await assert.rejects(control.send('press', { key: 'apps' }), { code: 'OPERATION_UNSUPPORTED' });
  assert.equal(control.capabilities().ops.navigate.via, null);
  assert.equal(control.capabilities().state, 'ready');
});

test('em paisagem o WDA descreve a tela girada e as contas seguem a escala dela', async t => {
  const { control, wda, native } = await device(t);
  wda.state.source = { value: { ...wda.state.source.value, rect: { x: 0, y: 0, width: 874, height: 402 }, children: [] } };
  wda.state.screen = { value: { ...wda.state.screen.value, screenSize: { width: 874, height: 402 } } };
  await native.rotate('landscape');
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/orientation', body: { orientation: 'LANDSCAPE' } });
  const seen = await control.observe();
  assert.match(seen.text, /^obs 1 · ios · 2622x1206/);
  await control.send('tap', { at: { x: 1311, y: 603 } });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 437, y: 201 });
});

test('o agente que ainda não abriu não derruba a sessão: a observação diz o motivo e o estado é preparing', async t => {
  const reason = 'o agente do iOS está sendo compilado pela primeira vez (leva alguns minutos); tente de novo logo';
  const manager = { ready: async () => { throw Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason } }); }, state: () => 'building', reason: () => reason, warm() {} };
  const native = createIosNative({ wda: manager });
  const control = createDeviceControl({ native, platform: 'ios' });
  assert.equal(control.capabilities().state, 'preparing');
  await assert.rejects(control.observe(), error => error.code === 'OPERATION_UNSUPPORTED' && error.details.reason.includes('compilado pela primeira vez'));
});

test('na WebView o gesto no elemento da página é o toque nativo no lugar dele (o WebKit não tem Input) e a página segue lida pelo inspetor', async t => {
  const calls = [];
  const page = { observe: async () => ({ screen: { w: 1206, h: 2622 }, nodes: [{ key: '9', role: 'link', name: 'Entrar', rect: { x: 100, y: 200, w: 300, h: 90 }, source: 'web', actions: ['tap'], children: [] }] }),
    tap: async () => { calls.push('Input'); }, url: async () => 'https://app.test/' };
  const wda = await fakeWda({ source: 'source-safari-typing.json' }); t.after(wda.close);
  const manager = { ready: async () => createWdaClient({ port: wda.port }), state: () => 'ready', reason: () => '', warm() {} };
  const native = createIosNative({ wda: manager, web: page, sleep: noSleep });
  const control = createDeviceControl({ native, web: withNativeGestures(page, native), platform: 'ios', sleep: noSleep });
  const seen = await control.observe();
  assert.match(seen.text, /\[e\d+\] webview "WebView" 0,0 1206x2622 native\n\s+\[e\d+\] link "Entrar" 100,200 300x90 web/);
  await control.send('tap', { ref: refOf(seen.text, 'link', 'Entrar') });
  assert.deepEqual(calls, [], 'nenhum Input.* do protocolo');
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 83.33, y: 81.67 });
});

test('página real do Safari: o WKWebView fica sob as barras, e a página começa 186 px abaixo do canto do nó; a posição vem do que a própria tela mostra', async t => {
  // Both files were printed by the real thing on a Simulator: the page's tree by the Web Inspector walker, the screen by WDA.
  const web = JSON.parse(readFileSync(new URL('../fixtures/wda/web-observe-page.json', import.meta.url), 'utf8'));
  const page = { observe: async () => web, url: async () => 'http://localhost/' };
  const wda = await fakeWda({ source: 'source-webview-page.json' }); t.after(wda.close);
  const manager = { ready: async () => createWdaClient({ port: wda.port }), state: () => 'ready', reason: () => '', warm() {} };
  const native = createIosNative({ wda: manager, web: page, sleep: noSleep });
  const control = createDeviceControl({ native, web: withNativeGestures(page, native), platform: 'ios', sleep: noSleep });
  const seen = await control.observe();
  assert.match(seen.text, /button "Tocar na sombra" 24,381 637x213 web/, 'a página, no lugar onde o botão aparece na tela (195 + 186)');
  await control.send('tap', { ref: refOf(seen.text, 'button', 'Tocar na sombra') });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 114.33, y: 162.67 });
});

test('iPhone de verdade: os botões de volume existem e a captura vem do agente; no Simulador continuam sem volume', async t => {
  const real = await device(t, { buttons: ['action', 'home', 'volumeUp', 'volumeDown'], deps: { physical: true, capture: async () => 'x' } });
  await real.control.send('press', { key: 'volumeup', check: false });
  assert.deepEqual(real.wda.state.calls.at(-1), { method: 'POST', path: '/wda/pressButton', body: { name: 'volumeUp' } });
  await real.control.send('press', { key: 'volumedown', check: false });
  assert.equal(real.wda.state.calls.at(-1).body.name, 'volumeDown');
  const simulator = await device(t);
  await assert.rejects(simulator.control.send('press', { key: 'volumeup', check: false }), error => error.code === 'OPERATION_UNSUPPORTED' && /não tem botões de volume/.test(error.details.reason));
});

test('o cliente do WDA pega a captura da tela do próprio agente em base64', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  assert.equal(Buffer.from(await client.screenshot(), 'base64').toString(), 'png-de-prova');
});
