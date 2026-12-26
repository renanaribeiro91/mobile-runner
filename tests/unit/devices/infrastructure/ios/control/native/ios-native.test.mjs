import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fakeWda } from '../../../../../../support/devices/fake-wda.mjs';
import { createWdaClient } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/client/wda-client.mjs';
import { createIosNative, iosKeyRefusal, withNativeGestures } from '../../../../../../../src/contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { createDeviceControl } from '../../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { navigatePage } from '../../../../../../../src/contexts/devices/application/session/flow/page-navigation.mjs';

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
  const { control, wda } = await device(t, { source: 'screens/source-safari-typing.json' });
  const seen = await control.observe();
  await control.send('type', { ref: refOf(seen.text, 'textbox', 'Endereço'), text: 'Olá ação 日本 😀' });
  const paths = wda.state.calls.map(call => call.path);
  assert.deepEqual(paths.filter(path => ['/wda/tap', '/wda/keys'].includes(path)), ['/wda/tap', '/wda/keys'], 'toca no campo para abrir o teclado e digita');
  assert.deepEqual(wda.state.calls.findLast(call => call.path === '/wda/keys').body, { value: ['Olá ação 日本 😀'] });
  await control.send('type', { text: 'só texto' });
  assert.deepEqual(wda.state.calls.findLast(call => call.path === '/wda/keys').body, { value: ['só texto'] });
});

test('limpar foca o campo e esvazia o que está com o teclado; apagar e enter são teclas digitadas', async t => {
  const { control, wda } = await device(t, { source: 'screens/source-safari-typing.json' });
  const seen = await control.observe();
  await control.send('clear', { ref: refOf(seen.text, 'textbox', 'Endereço') });
  assert.deepEqual(wda.state.calls.slice(-3).map(call => call.path), ['/wda/tap', '/element/active', '/element/F1/clear']);
  await control.send('press', { key: 'delete' });
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['\b'] });
  await control.send('press', { key: 'enter' });
  assert.deepEqual(wda.state.calls.at(-1).body, { value: ['\n'] });
});

const finger = call => call.body.actions[0].actions.filter(step => step.type === 'pointerMove').map(step => [step.x, step.y, step.duration]);

test('rolar, deslizar e arrastar: um só gesto do dedo, do ponto certo ao ponto certo, em pontos, com o tempo dele; rolar para baixo é o dedo subindo', async t => {
  const { control, wda } = await device(t);
  await control.send('scroll', { direction: 'down', amount: 0.5 });
  assert.equal(wda.state.calls.at(-1).path, '/actions');
  assert.deepEqual(finger(wda.state.calls.at(-1)), [[201, 655.67, 0], [201, 218.67, 220]]);
  await control.send('swipe', { direction: 'left', amount: 0.5 });
  assert.deepEqual(finger(wda.state.calls.at(-1)), [[301.67, 437, 0], [100.67, 437, 220]]);
  await control.send('drag', { at: { x: 300, y: 600 }, to: { x: 300, y: 1200 } });
  assert.deepEqual(finger(wda.state.calls.at(-1)), [[100, 200, 0], [100, 200, 600], [100, 400, 400]]);
  await control.send('swipe', { at: { x: 300, y: 600 }, to: { x: 300, y: 1200 }, path: [{ x: 300, y: 600, t: 0 }, { x: 330, y: 900, t: 40 }, { x: 300, y: 1200, t: 300 }] });
  assert.deepEqual(finger(wda.state.calls.at(-1)), [[100, 200, 0], [110, 300, 40], [100, 400, 260]]);
  await control.send('long_press', { at: { x: 300, y: 600 }, durationMs: 1500 });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 100, y: 200, duration: 1.5 });
});

test('subir da borda de baixo é o gesto de início do iPhone, que a automação não injeta: vira o botão início', async t => {
  const { control, wda } = await device(t);
  await control.send('swipe', { at: { x: 600, y: 2610 }, to: { x: 600, y: 1500 }, durationMs: 200 });
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/wda/pressButton', body: { name: 'home' } });
  await control.send('swipe', { at: { x: 600, y: 1500 }, to: { x: 600, y: 600 }, durationMs: 200 });
  assert.equal(wda.state.calls.at(-1).path, '/actions');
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
  const seen = await control.observe();
  assert.match(seen.text, /^obs 1 · ios · 2622x1206/);
  await control.send('tap', { at: { x: 1311, y: 603 } });
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 437, y: 201 });
});

test('o agente que ainda não abriu não derruba a sessão: a observação diz o motivo (não é operação inexistente), o estado é preparing e as operações não aparecem como disponíveis', async t => {
  const reason = 'o agente do iOS está sendo compilado pela primeira vez (leva alguns minutos); tente de novo logo';
  const manager = { ready: async () => { throw Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason } }); }, state: () => 'building', reason: () => reason, warm() {} };
  const native = createIosNative({ wda: manager });
  const control = createDeviceControl({ native, platform: 'ios' });
  assert.equal(control.capabilities().state, 'preparing');
  await assert.rejects(control.observe(), error => error.code === 'WDA_UNAVAILABLE' && error.details.reason.includes('compilado pela primeira vez'));
  const { ops } = control.capabilities();
  assert.deepEqual([ops.tap.via, ops.tap.notReady, ops.observe.reason], [null, true, reason]);
});

test('na WebView o gesto no elemento da página é o toque nativo no lugar dele (o WebKit não tem Input) e a página segue lida pelo inspetor', async t => {
  const calls = [];
  const page = { observe: async () => ({ screen: { w: 1206, h: 2622 }, nodes: [{ key: '9', role: 'link', name: 'Entrar', rect: { x: 100, y: 200, w: 300, h: 90 }, source: 'web', actions: ['tap'], children: [] }] }),
    tap: async () => { calls.push('Input'); }, url: async () => 'https://app.test/' };
  const wda = await fakeWda({ source: 'screens/source-safari-typing.json' }); t.after(wda.close);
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
  const web = JSON.parse(readFileSync(new URL('../../../../../../fixtures/wda/screens/web-observe-page.json', import.meta.url), 'utf8'));
  const page = { observe: async () => web, url: async () => 'http://localhost/' };
  const wda = await fakeWda({ source: 'screens/source-webview-page.json' }); t.after(wda.close);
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

test('aparelho bloqueado sem senha: o Runner desbloqueia uma vez e repete o toque; com senha avisa, espera a pessoa e segue', async () => {
  const run = async (passcode, unlocksAfter = Infinity) => {
    let locked = true, taps = 0, waits = 0;
    const client = { screen: async () => ({ scale: 1, w: 100, h: 100 }), locked: async () => locked, unlock: async () => { if (!passcode) locked = false; },
      tap: async () => { if (locked) throw Object.assign(new Error(), { code: 'DEVICE_OPERATION_FAILED' }); taps++; } };
    const native = createIosNative({ wda: { ready: async () => client, state: () => 'ready', reason: () => '', warm() {} }, note: (text, severity) => notes.push([text, severity]), sleep: async () => { if (++waits >= unlocksAfter) locked = false; } });
    await native.tap({ rect: { x: 0, y: 0, w: 10, h: 10 } }, {});
    return taps;
  };
  const notes = [];
  assert.equal(await run(false), 1);
  assert.deepEqual(notes, [['Desbloqueou o aparelho', undefined]]);
  assert.equal(await run(true, 3), 1);
  assert.match(notes.at(-1)[0], /o agente continua sozinho/);
  await assert.rejects(run(true), { code: 'DEVICE_LOCKED' });
});

test('alerta do sistema (SpringBoard) aparece na árvore com os botões e tocar no botão aceita o alerta pelo nome', async t => {
  const { control, wda } = await device(t);
  wda.state.alert = { text: 'Permitir que "App" rastreie sua atividade?', buttons: ['Pedir ao App para Não Rastrear', 'Permitir'] };
  const seen = await control.observe();
  assert.match(seen.text, /\[e\d+\] dialog "Permitir que "App" rastreie sua atividade\?"/);
  const done = await control.send('tap', { ref: refOf(seen.text, 'button', 'Pedir ao App para Não Rastrear') });
  assert.deepEqual(wda.state.calls.at(-1), { method: 'POST', path: '/alert/accept', body: { name: 'Pedir ao App para Não Rastrear' } });
  assert.equal(done.resumo, 'Tocou em "Pedir ao App para Não Rastrear" no alerta do sistema');
});

test('sem alerta a árvore não ganha diálogo; com a página já lida e o quadro nativo guardado, um alerta novo força nova leitura nativa', async t => {
  const web = JSON.parse(readFileSync(new URL('../../../../../../fixtures/wda/screens/web-observe-page.json', import.meta.url), 'utf8'));
  const page = { observe: async () => web, url: async () => 'http://localhost/' };
  const wda = await fakeWda({ source: 'screens/source-webview-page.json' }); t.after(wda.close);
  const manager = { ready: async () => createWdaClient({ port: wda.port }), state: () => 'ready', reason: () => '', warm() {} };
  const native = createIosNative({ wda: manager, web: page, sleep: noSleep });
  const control = createDeviceControl({ native, web: withNativeGestures(page, native), platform: 'ios', sleep: noSleep });
  assert.doesNotMatch((await control.observe()).text, /dialog/);
  assert.doesNotMatch((await control.observe()).text, /dialog/);
  wda.state.alert = { text: 'Permitir notificações?', buttons: ['Não permitir', 'Permitir'] };
  const seen = await control.observe();
  assert.match(seen.text, /dialog "Permitir notificações\?"/);
  assert.match(seen.text, /button "Permitir"/);
});

test('com o controle desligado nada sobe o automatizador do iPhone: capabilities lê o estado sem pedir, e uma tecla que o iPhone não tem é recusada antes de pedir', async () => {
  let asked = 0;
  const manager = { ready: async () => { asked += 1; throw new Error('não deveria abrir'); }, state: () => 'idle', reason: () => 'Preparando', warm() { asked += 1; } };
  const native = createIosNative({ wda: manager, sleep: noSleep });
  const control = createDeviceControl({ native, platform: 'ios', sleep: noSleep });
  assert.equal(control.capabilities().state, 'preparing');
  await assert.rejects(control.send('press', { key: 'back', check: false }, { by: 'person' }), { code: 'OPERATION_UNSUPPORTED' });
  assert.equal(asked, 0);
  await assert.rejects(navigatePage({ run: null, platform: 'ios', control, action: 'back' }), { code: 'OPERATION_UNSUPPORTED' });
  assert.equal(asked, 0, 'o Voltar da pessoa no iPhone é recusado como botão que não existe, sem abrir o automatizador');
  assert.equal(iosKeyRefusal('back', true).code, 'OPERATION_UNSUPPORTED');
  assert.match(iosKeyRefusal('volumeup', false).details.reason, /volume/i);
  assert.equal(iosKeyRefusal('home', false), null);
  assert.equal(iosKeyRefusal('volumeup', true), null);
  const sent = [];
  await navigatePage({ run: null, platform: 'android', control: { send: async (...args) => { sent.push(args); } }, action: 'back' });
  assert.deepEqual(sent[0][1], { key: 'back', check: false });
});

const readings = wda => wda.state.calls.filter(call => call.path === '/appium/settings');

test('rolar perto do rodapé nunca vira o botão início: o dedo fica fora das bordas do sistema', async t => {
  const { control, wda } = await device(t);
  for (const args of [{ at: { x: 600, y: 2550 } }, { at: { x: 600, y: 2000 } }, { amount: 1 }]) {
    await control.send('scroll', { direction: 'down', ...args });
    assert.equal(wda.state.calls.at(-1).path, '/actions', JSON.stringify(args));
    const [[, from], [, to]] = finger(wda.state.calls.at(-1));
    assert.ok(from <= 874 * 0.95 && to >= 874 * 0.05 && from > to, `${from} → ${to}`);
  }
});

test('o agente do iPhone sabe qual é o app testado, uma vez só, e de novo se perder a sessão', async t => {
  const { control, wda } = await device(t, { deps: { appId: 'com.apple.Preferences' } });
  await control.observe(); await control.observe();
  assert.deepEqual(readings(wda).map(call => call.body), [{ settings: { defaultActiveApplication: 'com.apple.Preferences' } }]);
  wda.state.forgetSession();
  await control.send('press', { key: 'home' });
  assert.equal(readings(wda).length, 2);
});

test('esperar sumir com outro app na frente não responde pronto: diz que o app não foi lido', async t => {
  const { control, wda } = await device(t, { deps: { appId: 'com.apple.mobilesafari' } });
  await control.observe();
  const [app, tree] = [wda.state.active, wda.state.source];
  wda.state.active = { value: { bundleId: 'com.apple.springboard', name: 'SpringBoard' } };
  wda.state.source = { value: { ...tree.value, children: [] } };
  const covered = await control.wait({ for: { text: 'Geral', gone: true }, timeoutMs: 300, intervalMs: 100 });
  assert.deepEqual([covered.ok, covered.motivo, covered.naoLido], [false, 'TIMEOUT', 'outro app na frente: SpringBoard']);
  wda.state.active = app;
  assert.equal((await control.wait({ for: { text: 'Geral', gone: true }, timeoutMs: 300, intervalMs: 100 })).ok, true);
});

test('digitar no campo: toca só quando o teclado não está nele, e texto que não entrou é erro', async t => {
  const { control, wda } = await device(t, { source: 'screens/source-safari-typing.json' });
  const ref = refOf((await control.observe()).text, 'textbox', 'Endereço');
  await control.send('type', { ref, text: 'abc' });
  assert.equal(wda.state.calls.filter(call => call.path === '/wda/tap').length, 1);
  wda.state.fieldRect = { x: 0, y: 0, width: 402, height: 874 };
  const typed = await control.send('type', { ref, text: 'def' });
  assert.equal(wda.state.calls.filter(call => call.path === '/wda/tap').length, 1, 'o teclado já está no campo');
  assert.equal(typed.confirmado, undefined);
  wda.state.fieldStuck = true;
  await assert.rejects(control.send('type', { ref, text: 'ghi' }), { code: 'TYPE_NO_EFFECT' });
});

test('notificação sobre o app: o toque do agente no topo espera ela sair e nunca a abre; embaixo toca na hora; a pessoa toca quando quiser', async t => {
  const { control, wda } = await device(t, { deps: { appId: 'com.apple.mobilesafari' } });
  const taps = () => wda.state.calls.filter(call => call.path === '/wda/tap').length;
  wda.state.banner = 3;
  assert.equal((await control.send('tap', { at: { x: 600, y: 300 } })).ok, true);
  assert.deepEqual([wda.state.banner < 1, taps()], [true, 1]);
  wda.state.banner = 1000;
  await assert.rejects(control.send('tap', { at: { x: 600, y: 300 } }), { code: 'NOTIFICATION_OVER_APP' });
  assert.equal(taps(), 1);
  await control.send('tap', { at: { x: 600, y: 1800 } });
  await control.send('tap', { at: { x: 600, y: 300 } }, { by: 'person' });
  assert.equal(taps(), 3);
});

test('notificação entrando: um olhar que diz app no topo não basta para tocar, ela é recolhida antes', async t => {
  const { control, wda } = await device(t, { deps: { appId: 'com.apple.mobilesafari' } });
  Object.assign(wda.state, { arriving: [false], banner: 1000, bannerStays: true });
  await control.send('tap', { at: { x: 600, y: 300 } });
  assert.deepEqual(wda.state.calls.map(call => call.path).filter(path => ['/actions', '/wda/tap'].includes(path)), ['/actions', '/wda/tap']);
});

test('o texto que não entrou na primeira é digitado de novo, uma vez só; a notificação que não sai é dispensada', async t => {
  const { control, wda } = await device(t, { source: 'screens/source-safari-typing.json', deps: { appId: 'com.apple.mobilesafari' } });
  const ref = refOf((await control.observe()).text, 'textbox', 'Endereço');
  wda.state.fieldStuck = 1;
  assert.equal((await control.send('type', { ref, text: 'abc' })).confirmado, undefined);
  assert.equal(wda.state.fieldValue, 'abc');
  Object.assign(wda.state, { banner: 1000, bannerStays: true });
  assert.equal((await control.send('tap', { at: { x: 600, y: 300 } })).ok, true);
  assert.deepEqual(finger(wda.state.calls.findLast(call => call.path === '/actions')).map(([, y]) => y), [80.4, 0]);
});
