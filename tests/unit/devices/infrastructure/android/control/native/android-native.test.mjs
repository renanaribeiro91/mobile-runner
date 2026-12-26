import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAndroidNative } from '../../../../../../../src/contexts/devices/infrastructure/android/control/native/android-native.mjs';
import { createDeviceControl } from '../../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { fuseWebView } from '../../../../../../../src/contexts/devices/domain/screen/tree/webview/webview.mjs';

const fixture = name => readFileSync(new URL(`../../../../../../fixtures/uiautomator/${name}`, import.meta.url), 'utf8');
const noSleep = async () => {};
const webNode = (key, name, rect) => ({ key, role: 'button', name, rect, source: 'web', actions: ['tap'], children: [] });

const shade = region => `      5: name='485e533 NotificationShade', id=155, displayId=0, inputConfig=NOT_FOCUSABLE | TRUSTED_OVERLAY, frame=[0,0][1080,2400], touchableRegion=${region}, ownerPid=889\n`;
function device({ dump = fixture('webview.xml'), web, clock = { t: 0 } } = {}) {
  const adbCalls = [], inputs = [];
  const state = { dump, banner: 0, looks: 0, region: '[42,0][1038,473]' };
  const adb = async args => { adbCalls.push(args); if (args[0] === 'exec-out') return state.dump; if (args.at(-1).includes('dumpsys input')) { state.looks++; return state.banner-- > 0 ? shade(state.region) : ''; } if (args.includes('size')) return 'Physical size: 1080x2400\n'; return ''; };
  const page = web ?? { observe: async () => ({ screen: { w: 1080, h: 2000, scale: 2.625 }, nodes: [webNode('7', 'Entrar', { x: 100, y: 120, w: 400, h: 100 })], loading: false }), calls: [],
    async tap(entry) { this.calls.push(['tap', entry.key]); } };
  const native = createAndroidNative({ adb, input: async action => { inputs.push(action); }, web: page, now: () => clock.t, sleep: noSleep });
  return { adbCalls, inputs, state, page, native, clock, control: createDeviceControl({ native, web: page, platform: 'android', sleep: noSleep }) };
}
const refOf = (text, name) => text.match(new RegExp(`\\[(e\\d+)\\] \\w+ "${name}"`))[1];

test('a página entra dentro do nó da WebView, na posição da tela, e o nativo que estava ali sai', async () => {
  const { control } = device();
  const seen = await control.observe();
  assert.match(seen.text, /\[e\d+\] webview "Página" 0,296 1080x2000 native/);
  assert.match(seen.text, /\n {2}\[e\d+\] button "Entrar" 100,416 400x100 web/);
  assert.equal(seen.text.match(/"Entrar"/g).length, 1, 'sem duplicata do botão nativo de dentro da WebView');
  assert.match(seen.text, /\[e\d+\] button "Menu"/);
  assert.doesNotMatch(seen.text, /sem:/);
});

test('matemática web para tela: origem da WebView mais o retângulo da página, sem escala extra; sem WebView a página não é ancorada', () => {
  const native = [{ role: 'webview', rect: { x: 40, y: 300, w: 1000, h: 1900 }, source: 'native', children: [{ role: 'button', rect: { x: 0, y: 0, w: 1, h: 1 }, children: [] }] }];
  const web = [{ role: 'generic', rect: { x: 0, y: 0, w: 1000, h: 400 }, children: [{ role: 'link', rect: { x: 10, y: 20, w: 30, h: 40 }, children: [] }] }];
  const fused = fuseWebView(native, web);
  assert.deepEqual(fused.nodes[0].children[0].rect, { x: 40, y: 300, w: 1000, h: 400 });
  assert.deepEqual(fused.nodes[0].children[0].children[0].rect, { x: 50, y: 320, w: 30, h: 40 });
  assert.equal(fused.nodes[0].children.length, 1);
  assert.deepEqual(fuseWebView([{ role: 'text', rect: { x: 0, y: 0, w: 1, h: 1 }, children: [] }], web).webview, false);
  assert.deepEqual(fuseWebView(undefined, web), { nodes: web, placed: false, webview: false });
  const two = [{ role: 'webview', rect: { x: 0, y: 0, w: 10, h: 10 }, children: [] }, { role: 'webview', rect: { x: 0, y: 100, w: 500, h: 500 }, children: [] }];
  assert.equal(fuseWebView(two, web).nodes[1].children.length, 1, 'a maior WebView recebe a página');
});

test('refs ficam estáveis entre leituras e cada ação vai ao dono do ref', async () => {
  const { control, inputs, page } = device();
  const first = await control.observe();
  const second = await control.observe();
  assert.equal(refOf(first.text, 'Entrar'), refOf(second.text, 'Entrar'));
  assert.equal(refOf(first.text, 'Menu'), refOf(second.text, 'Menu'));
  await control.send('tap', { ref: refOf(second.text, 'Menu') });
  assert.deepEqual(inputs, [{ action: 'tap', x: 540, y: 196 }]);
  await control.send('tap', { ref: refOf(second.text, 'Entrar') });
  assert.deepEqual(page.calls, [['tap', '7']]);
  assert.equal(inputs.length, 1);
});

test('árvore nativa que não sai (tela nunca ociosa): a página segue, o motivo vai no cabeçalho e o adb não é chamado de novo logo em seguida', async () => {
  const { control, adbCalls, clock, state } = device({ dump: fixture('idle.txt') });
  const seen = await control.observe();
  assert.match(seen.text, /sem: native\.tree \(a tela nunca fica parada/);
  assert.match(seen.text, /web\.position/);
  assert.match(seen.text, /\[e\d+\] button "Entrar" 100,120 400x100 web/);
  const dumps = () => adbCalls.filter(args => args[0] === 'exec-out').length;
  assert.equal(dumps(), 1);
  await control.observe();
  assert.equal(dumps(), 1, 'dentro da janela de espera não repete');
  clock.t = 6000;
  state.dump = fixture('webview.xml');
  assert.doesNotMatch((await control.observe()).text, /native\.tree/);
  assert.equal(dumps(), 2);
});

test('saída vazia tenta o segundo destino do dump; erro do adb vira NATIVE_TREE_UNAVAILABLE', async () => {
  const targets = [];
  const native = createAndroidNative({ adb: async args => { targets.push(args.at(-1)); return args.at(-1) === '/dev/stdout' ? fixture('home.xml') : ''; }, input: async () => {} });
  assert.equal((await native.observe()).nodes.length, 1);
  assert.deepEqual(targets.filter(target => target.startsWith('/dev/')), ['/dev/tty', '/dev/stdout']);
  const dead = createAndroidNative({ adb: async () => { throw new Error('offline'); }, input: async () => {} });
  await assert.rejects(dead.observe(), error => error.code === 'NATIVE_TREE_UNAVAILABLE');
});

test('WebView sem DOM legível: o nó diz o motivo e a página aparece como faltando', async () => {
  const { control } = device({ web: { observe: async () => { throw Object.assign(new Error(), { code: 'WEBVIEW_NOT_DEBUGGABLE' }); } } });
  const seen = await control.observe();
  assert.match(seen.text, /webview "Página" .* opaque:sem DOM/);
  assert.match(seen.text, /sem: web\.tree \(WEBVIEW_NOT_DEBUGGABLE\)/);
});

test('tela sem WebView não reclama de página que ela não tem', async () => {
  const { control } = device({ dump: fixture('home.xml'), web: { observe: async () => { throw Object.assign(new Error(), { code: 'WEBVIEW_NOT_DEBUGGABLE' }); } } });
  assert.doesNotMatch((await control.observe()).text, /sem:/);
});

test('source web lê só a página, sem pedir a árvore ao aparelho', async () => {
  const { control, adbCalls } = device();
  const seen = await control.observe({ source: ['web'], format: 'json' });
  assert.equal(adbCalls.length, 0);
  assert.deepEqual(seen.nodes.map(node => node.name), ['Entrar']);
});

test('rolar mostra o que está abaixo (dedo sobe, sem arremesso); deslizar segue o dedo; arrastar vai ao destino', async () => {
  const { control, inputs } = device({ dump: fixture('home.xml') });
  await control.observe();
  await control.send('scroll', { direction: 'down', check: false });
  await control.send('swipe', { direction: 'down', amount: 0.25, check: false });
  await control.send('swipe', { at: { x: 5, y: 6 }, to: { x: 7, y: 8 }, durationMs: 90, check: false });
  await control.send('drag', { at: { x: 100, y: 200 }, to: { x: 300, y: 400 }, check: false });
  assert.deepEqual(inputs, [
    { action: 'drag', x: 540, y: 1800, x2: 540, y2: 600 },
    { action: 'swipe', x: 540, y: 900, x2: 540, y2: 1500 },
    { action: 'swipe', x: 5, y: 6, x2: 7, y2: 8, durationMs: 90 },
    { action: 'drag', x: 100, y: 200, x2: 300, y2: 400, durationMs: undefined },
  ]);
});

test('digitar com ref foca o campo antes; campo já focado não leva toque; teclas vão como tecla', async () => {
  const { control, inputs } = device({ dump: fixture('home.xml') });
  const seen = await control.observe();
  await control.send('type', { ref: refOf(seen.text, 'CPF'), text: '123', check: false });
  assert.deepEqual(inputs, [{ action: 'text', text: '123' }]);
  const senha = seen.text.match(/\[(e\d+)\] textbox "senha"/)[1];
  await control.send('type', { ref: senha, text: 'x', check: false });
  assert.deepEqual(inputs.slice(1), [{ action: 'tap', x: 540, y: 500 }, { action: 'text', text: 'x' }]);
  await control.send('press', { key: 'home', check: false });
  assert.deepEqual(inputs.at(-1), { action: 'key', key: 'home' });
});

test('capacidades do Android refletem o que existe', () => {
  const { control } = device();
  const { ops } = control.capabilities();
  assert.equal(ops.tap.via, 'native+web');
  assert.equal(ops.drag.via, 'native');
  assert.match(ops.navigate.reason, /WebView/);
  assert.equal(ops.screenshot.via, null);
  assert.deepEqual([ops.observe.via, ops.observe.degraded], ['native+web', true]);
});

test('limpar apaga o tamanho do texto que o campo tem agora, lido na árvore, e não um número fixo', async () => {
  const { control, inputs, state } = device({ dump: fixture('home.xml') });
  const seen = await control.observe();
  const senha = seen.text.match(/\[(e\d+)\] textbox "senha"/)[1];
  await control.send('clear', { ref: senha, check: false });
  assert.deepEqual(inputs.at(-1), { action: 'clear', length: 'segredo'.length });
  state.dump = fixture('home.xml').replace('text="segredo"', 'text="uma frase bem mais longa que a lida antes"');
  await control.send('clear', { ref: senha, check: false });
  assert.deepEqual(inputs.at(-1), { action: 'clear', length: 'uma frase bem mais longa que a lida antes'.length });
  state.dump = fixture('idle.txt');
  await control.send('clear', { ref: senha, check: false });
  assert.deepEqual(inputs.at(-1), { action: 'clear', length: 'segredo'.length }, 'sem a árvore agora, vale o que a última leitura viu');
});

test('digitar sem elemento vai ao campo da página que está em foco (acentos); sem campo da página vai ao teclado do aparelho', async () => {
  const typed = [];
  const page = { observe: async () => ({ screen: { w: 1, h: 1, scale: 1 }, nodes: [], loading: false }), editable: async () => page.focused, focused: true,
    type: async (entry, args) => { typed.push([entry, args.text]); } };
  const { control, inputs } = device({ web: page });
  await control.send('type', { text: 'ação', check: false });
  assert.deepEqual(typed, [[undefined, 'ação']]);
  assert.equal(inputs.length, 0);
  page.focused = false;
  await control.send('type', { text: 'abc', check: false });
  assert.deepEqual(inputs, [{ action: 'text', text: 'abc' }]);
  page.editable = async () => { throw new Error('página fechada'); };
  await control.send('type', { text: 'def', check: false });
  assert.deepEqual(inputs.at(-1), { action: 'text', text: 'def' });
});

test('com o teclado na tela, a observação traz o nó do teclado (a árvore não o lista) e fechar o teclado manda Voltar', async () => {
  const inputs = [];
  const shown = 'InsetsSource id=3 type=ime frame=[0,1624][1080,2400] visibleFrame=[0,1624][1080,2400] visible=true';
  const adb = async args => args.at(-1).startsWith('dumpsys') ? shown : fixture('home.xml');
  const native = createAndroidNative({ adb, input: async action => { inputs.push(action); } });
  const seen = await native.observe();
  const keyboard = seen.nodes.find(node => node.role === 'keyboard');
  assert.deepEqual(keyboard.rect, { x: 0, y: 1624, w: 1080, h: 776 });
  await native.dismissKeyboard();
  assert.deepEqual(inputs, [{ action: 'key', key: 'back' }]);
  const down = createAndroidNative({ adb: async args => args.at(-1).startsWith('dumpsys') ? 'InsetsSource id=3 type=ime frame=[0,1624][1080,2400] visible=false' : fixture('home.xml'), input: async () => {} });
  assert.equal((await down.observe()).nodes.some(node => node.role === 'keyboard'), false);
});

test('o adaptador do Android entrega o dedo ao vivo e a capacidade do injetor só quando recebe os dois', async () => {
  const events = [];
  const touch = async (phase, x, y) => { events.push([phase, x, y]); };
  const native = createAndroidNative({ adb: async () => '', input: async () => {}, touch, liveTouch: () => true });
  await native.touch('down', 1, 2);
  assert.deepEqual(events, [['down', 1, 2]]);
  assert.equal(native.liveTouch(), true);
  const plain = createAndroidNative({ adb: async () => '', input: async () => {} });
  assert.equal(plain.touch, undefined);
  assert.equal(createDeviceControl({ native: plain, platform: 'android' }).capabilities().liveTouch, false);
  assert.equal(createDeviceControl({ native, platform: 'android' }).capabilities().liveTouch, true);
});

test('tela apagada sem senha: o Runner acorda o aparelho e lê de novo; atrás de bloqueio seguro avisa, espera a pessoa e segue', async () => {
  const run = async ({ secure, unlocksAfter = Infinity }) => {
    const keys = [];
    let asleep = true, locked = secure, waits = 0;
    const adb = async args => {
      if (args[0] === 'exec-out') { if (asleep || locked) return ''; return fixture('home.xml'); }
      if (args.includes('dumpsys') && args.includes('power')) return asleep ? 'mWakefulness=Asleep' : 'mWakefulness=Awake';
      if (args.includes('dumpsys') && args.includes('window')) return locked ? 'isKeyguardShowing=true' : '';
      if (args.includes('KEYCODE_WAKEUP')) { asleep = false; keys.push('wake'); }
      return '';
    };
    const native = createAndroidNative({ adb, input: async () => {}, sleep: async () => { if (++waits >= unlocksAfter) locked = false; } });
    return { seen: await native.observe({ scope: 'viewport' }), keys };
  };
  assert.deepEqual((await run({ secure: false })).keys, ['wake']);
  assert.ok((await run({ secure: true, unlocksAfter: 3 })).seen.nodes.length);
  await assert.rejects(run({ secure: true }), { code: 'DEVICE_LOCKED' });
});

test('diálogo do sistema na frente (permissão): o quadro nativo guardado não vale e a árvore é lida de novo', async () => {
  let focus = 'mCurrentFocus=Window{1a2b u0 com.example.app/com.example.app.MainActivity}';
  const adbCalls = [];
  const adb = async args => { adbCalls.push(args); if (args[0] === 'exec-out') return fixture('webview.xml'); return args.at(-1).includes('mCurrentFocus') ? focus : ''; };
  const page = { observe: async () => ({ screen: { w: 1080, h: 2000, scale: 2.625 }, nodes: [webNode('7', 'Entrar', { x: 100, y: 120, w: 400, h: 100 })], loading: false }) };
  let clock = 0;
  const native = createAndroidNative({ adb, input: async () => {}, web: page, sleep: noSleep, now: () => clock });
  const dumps = () => adbCalls.filter(args => args[0] === 'exec-out').length;
  const facts = () => adbCalls.filter(args => String(args.at(-1)).includes('mCurrentFocus')).length;
  await native.observe(); await native.observe();
  assert.equal(dumps(), 1, 'a tela calma reaproveita o quadro nativo');
  assert.equal(facts(), 1, 'teclado e janela em foco vêm de uma chamada só, repartida entre leituras seguidas');
  clock = 1000;
  focus = 'mCurrentFocus=Window{9f u0 com.google.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity}';
  await native.observe();
  assert.equal(dumps(), 2, 'o diálogo do sistema força nova leitura');
});

test('leitura que falha por tela em transição não acorda o aparelho; sem resposta, sim', async () => {
  const calls = [];
  const adb = async args => { calls.push(args.join(' ')); if (args[0] === 'exec-out') throw new Error('adb'); return ''; };
  const native = createAndroidNative({ adb, input: async () => {}, sleep: noSleep });
  await assert.rejects(native.observe(), { code: 'NATIVE_TREE_UNAVAILABLE' });
  assert.ok(calls.some(call => call.includes('dumpsys power')), 'sem resposta do aparelho: confere se dorme');
  const quiet = [];
  const idle = createAndroidNative({ adb: async args => { quiet.push(args.join(' ')); return args[0] === 'exec-out' ? '<hierarchy rotation="0"></hierarchy>' : ''; }, input: async () => {}, sleep: noSleep });
  await assert.rejects(idle.observe(), { code: 'NATIVE_TREE_UNAVAILABLE' });
  assert.ok(quiet.some(call => call.includes('dumpsys power')), 'resposta vazia: confere se dorme');
});

test('tela em transição (sem raiz) não pergunta ao aparelho se dorme', async () => {
  const calls = [];
  const native = createAndroidNative({ adb: async args => { calls.push(args.join(' ')); return args[0] === 'exec-out' ? 'ERROR: null root node returned by UiTestAutomationBridge.' : ''; }, input: async () => {}, sleep: noSleep });
  await assert.rejects(native.observe(), { code: 'NATIVE_TREE_UNAVAILABLE' });
  assert.equal(calls.some(call => call.includes('dumpsys power')), false);
});

const SWIPED = { action: 'swipe', x: 540, y: 331, x2: 540, y2: 0, durationMs: 150 };
test('com uma notificação sobre o app, o toque do agente ali a recolhe, espera ela sair e nunca a abre', async () => {
  const { control, inputs, state } = device();
  await control.observe();
  state.banner = 3;
  await control.send('tap', { at: { x: 540, y: 200 } });
  assert.deepEqual([state.looks, inputs], [4, [SWIPED, { action: 'tap', x: 540, y: 200 }]]);
  inputs.length = 0; state.banner = 1000;
  await assert.rejects(control.send('tap', { at: { x: 540, y: 200 } }), { code: 'NOTIFICATION_OVER_APP' });
  assert.deepEqual(inputs, Array(4).fill(SWIPED), 'só recolhe: nada foi tocado');
});

test('fora da área da notificação, na página, com a gaveta aberta ou pela mão da pessoa, o toque sai na hora', async () => {
  const { control, inputs, state, page } = device();
  const seen = await control.observe();
  state.banner = 1000;
  await control.send('tap', { at: { x: 20, y: 200 } });
  await control.send('tap', { at: { x: 540, y: 600 } });
  assert.equal(state.looks, 2);
  await control.send('tap', { at: { x: 540, y: 1500 } });
  await control.send('tap', { ref: refOf(seen.text, 'Entrar') });
  await control.send('tap', { at: { x: 540, y: 200 } }, { by: 'person' });
  assert.equal(state.looks, 2, 'nem pergunta ao aparelho');
  state.region = '[-1080,-2400][2160,4800]';
  await control.send('tap', { at: { x: 540, y: 200 } });
  assert.deepEqual([inputs.length, page.calls.length], [5, 1]);
});
