import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogStore } from '../../../../../../src/contexts/observation/infrastructure/logs/storage/store/log-store.mjs';
import { createDeviceControl } from '../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createRefTable } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/refs.mjs';
import { fixture } from '../../../../../support/core/helpers.mjs';

const rect = (x, y, w = 100, h = 40) => ({ x, y, w, h });
const screen = { w: 400, h: 800, scale: 1 };
const node = (key, role, name, at, extra = {}) => ({ key, role, name, rect: at, source: 'web', actions: ['tap'], ...extra });
const noSleep = async () => {};

/** A page that records what it was asked to do; `scene` is what observe returns and may change between calls. */
function fakeAdapter(scene, extra = {}) {
  const calls = [];
  const adapter = { calls, scene, observe: async () => ({ screen, nodes: adapter.scene(), loading: adapter.loading }), ...extra };
  for (const op of ['tap', 'type', 'scroll', 'navigate', 'press']) adapter[op] ??= async (entry, args) => { calls.push([op, entry?.key, args]); };
  return adapter;
}
const login = () => [node('1', 'button', 'Entrar', rect(10, 100)), node('2', 'textbox', 'CPF', rect(10, 200), { actions: ['type'], state: { secure: false } })];

test('capacidades saem dos métodos que o adaptador tem, com o motivo do que falta e do que é limitado', () => {
  const web = fakeAdapter(login, { degraded: { press: 'Início não existe no navegador.' }, unsupported: { swipe: 'Gestos de dedo não existem aqui.' } });
  const { ops, platform, state } = createDeviceControl({ web, platform: 'web' }).capabilities();
  assert.deepEqual([platform, state], ['web', 'ready']);
  assert.deepEqual(ops.tap, { via: 'web' });
  assert.deepEqual(ops.press, { via: 'web', degraded: true, reason: 'Início não existe no navegador.' });
  assert.deepEqual(ops.swipe, { via: null, reason: 'Gestos de dedo não existem aqui.' });
  assert.equal(ops.drag.via, null);
  const both = createDeviceControl({ native: fakeAdapter(login), web }).capabilities();
  assert.equal(both.ops.tap.via, 'native+web');
});

test('operação sem método é Unsupported com o motivo, nunca emulada', async () => {
  const control = createDeviceControl({ web: fakeAdapter(login, { unsupported: { swipe: 'Gestos de dedo não existem aqui.' } }), sleep: noSleep });
  await control.observe();
  await assert.rejects(control.send('swipe', { direction: 'up' }), error => error.code === 'OPERATION_UNSUPPORTED' && error.details.reason === 'Gestos de dedo não existem aqui.');
  const bare = createDeviceControl({});
  await assert.rejects(bare.observe(), error => error.code === 'OPERATION_UNSUPPORTED');
});

test('observe devolve o texto compacto com o cabeçalho e age pelo ref, na fonte dona dele', async () => {
  const web = fakeAdapter(login);
  const native = fakeAdapter(() => [{ ...node(undefined, 'button', 'Voltar', rect(0, 0)), source: 'native', id: 'back', cls: 'Button' }]);
  const control = createDeviceControl({ native, web, platform: 'android', sleep: noSleep });
  const seen = await control.observe();
  assert.match(seen.text, /^obs 1 · android · 400x800 · 3 nós\n/);
  assert.match(seen.text, /\[e\d+\] button "Entrar" 10,100 100x40 web/);
  const entrar = seen.text.match(/\[(e\d+)\] button "Entrar"/)[1];
  const voltar = seen.text.match(/\[(e\d+)\] button "Voltar"/)[1];
  await control.send('tap', { ref: entrar });
  await control.send('tap', { ref: voltar });
  assert.deepEqual(web.calls.map(call => call[0]), ['tap']);
  assert.deepEqual(native.calls.map(call => call[0]), ['tap']);
  const only = await control.observe({ source: ['web'], format: 'json' });
  assert.deepEqual(only.nodes.map(item => item.name), ['Entrar', 'CPF']);
});

test('ref morto ou de outra leitura nunca vira erro: ref vivo vale, sumido devolve o que há na tela', async () => {
  let page = login;
  const web = fakeAdapter(() => page());
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  const unknown = await control.send('tap', { ref: 'e99' });
  assert.deepEqual([unknown.ok, unknown.ask], [false, 'NOT_FOUND']);
  assert.deepEqual(unknown.options.map(option => option.name), ['button "Entrar"', 'textbox "CPF"']);
  page = () => [node('2', 'textbox', 'CPF', rect(10, 200), { actions: ['type'] })];
  await control.observe();
  const gone = await control.send('tap', { ref: 'e1' });
  assert.deepEqual([gone.ok, gone.ask, gone.options.map(option => option.name)], [false, 'NOT_FOUND', ['textbox "CPF"']]);
  assert.equal((await control.send('type', { ref: 'e2', obs: 1, text: 'x' })).ok, true);
  assert.equal((await control.observe({ root: 'e1' })).obs > 0, true);
  assert.equal(web.calls.length, 1);
});

test('ref que morreu é reencontrado na tela atual pela identidade, com uma leitura só e dito em uma linha', async () => {
  let page = login;
  let reads = 0;
  const web = fakeAdapter(() => { reads++; return page(); });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  page = () => [node('7', 'button', 'Entrar', rect(10, 100)), node('2', 'textbox', 'CPF', rect(10, 200), { actions: ['type'] })];
  await control.observe();
  reads = 0;
  const done = await control.send('tap', { ref: 'e1', obs: 1 });
  assert.equal(done.ok, true);
  assert.equal(done.resumo, 'Tocou em "Entrar" (reencontrado na tela atual)');
  assert.deepEqual(web.calls.at(-1).slice(0, 2), ['tap', '7']);
  assert.equal(reads, 3, 'uma leitura que também acha o elemento, uma depois e a segunda olhada antes de dizer que nada mudou');
});

test('elemento movido é reencontrado onde está só se for o único igual; com vários, a ação com efeito recebe a lista curta só com eles', async () => {
  let page = () => [node('1', 'button', 'Excluir', rect(10, 100)), node('2', 'button', 'Ajuda', rect(10, 400))];
  const web = fakeAdapter(() => page(), { tap: async (entry, args) => {
    if (!page().some(candidate => candidate.key === entry.key)) throw Object.assign(new Error(), { code: 'STALE_REF' });
    web.calls.push(['tap', entry.key, args]);
  } });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  page = () => [node('5', 'button', 'Excluir', rect(10, 130)), node('6', 'button', 'Ajuda', rect(10, 420))];
  const moved = await control.send('tap', { ref: 'e1' });
  assert.equal(moved.ok, true);
  assert.equal(web.calls.at(-1)[1], '5');
  page = () => [node('8', 'button', 'Ajuda', rect(10, 100)), node('9', 'button', 'Ajuda', rect(10, 140)), node('3', 'link', 'Sobre', rect(10, 600))];
  const ambiguous = await control.send('tap', { ref: 'e2' });
  assert.deepEqual([ambiguous.ok, ambiguous.ask, ambiguous.options.map(option => option.name)], [false, 'AMBIGUOUS', ['button "Ajuda"', 'button "Ajuda"']]);
  assert.equal(web.calls.length, 1);
});

test('dois iguais, um claramente mais perto: a ação com efeito não escolhe sozinha; a espera (sem efeito) escolhe', async () => {
  let page = () => [node('1', 'button', 'Excluir', rect(10, 100)), node('2', 'button', 'Excluir', rect(10, 400))];
  const web = fakeAdapter(() => page(), { tap: async entry => { if (!page().some(candidate => candidate.key === entry.key)) throw Object.assign(new Error(), { code: 'STALE_REF' }); } });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  page = () => [node('5', 'button', 'Excluir', rect(10, 130)), node('6', 'button', 'Excluir', rect(10, 420))];
  const act = await control.send('tap', { ref: 'e1' });
  assert.deepEqual([act.ok, act.ask], [false, 'AMBIGUOUS']);
  assert.equal((await control.wait({ for: { ref: 'e1' }, timeoutMs: 100, intervalMs: 100 })).ok, true);
});

test('devolver a lista curta não registra falha da ação; uma falha de verdade registra', async () => {
  const events = [];
  let page = login;
  const web = fakeAdapter(() => page(), { tap: async entry => { if (!page().some(candidate => candidate.key === entry.key)) throw Object.assign(new Error(), { code: 'STALE_REF' }); } });
  const control = createDeviceControl({ web, log: async event => { events.push(event); }, sleep: noSleep });
  await control.observe();
  page = () => [node('2', 'textbox', 'CPF', rect(10, 200), { actions: ['type'] })];
  assert.equal((await control.send('tap', { ref: 'e1' })).ask, 'NOT_FOUND');
  assert.deepEqual(events, []);
});

test('observe com root que sumiu mostra a tela inteira e diz isso no cabeçalho', async () => {
  const control = createDeviceControl({ web: fakeAdapter(login), sleep: noSleep });
  const first = await control.observe();
  assert.doesNotMatch(first.text, /root pedido/);
  const gone = await control.observe({ root: 'e99' });
  assert.match(gone.text.split('\n')[0], /o root pedido não está na tela: a tela inteira/);
});

test('ações de um mesmo aparelho andam em fila, uma de cada vez', async () => {
  const order = [];
  const web = fakeAdapter(login, {
    tap: async (_entry, args) => { order.push(`começa ${args.n}`); await new Promise(resolve => setTimeout(resolve, 20)); order.push(`termina ${args.n}`); },
  });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  await Promise.all([control.send('tap', { ref: 'e1', n: 1 }), control.send('tap', { ref: 'e1', n: 2 })]);
  assert.deepEqual(order, ['começa 1', 'termina 1', 'começa 2', 'termina 2']);
});

test('digitar em campo seguro de tela do sistema é proibido; em campo seguro do app é permitido', async () => {
  const typed = [];
  const web = fakeAdapter(() => [node('1', 'textbox', 'Senha do aparelho', rect(0, 0), { state: { secure: true, system: true } }), node('2', 'textbox', 'Senha', rect(0, 50), { state: { secure: true } })], { type: async (_entry, args) => { typed.push(args.text); } });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  await assert.rejects(control.send('type', { ref: 'e1', text: '1234' }), { code: 'FORBIDDEN_TARGET' });
  await control.send('type', { ref: 'e2', text: 'login-de-teste' });
  assert.deepEqual(typed, ['login-de-teste']);
});

test('cada mudança deixa uma linha de atividade; digitado e parâmetros de endereço não entram', async () => {
  const events = [];
  const web = fakeAdapter(login);
  const clock = (() => { let t = 1000; return () => (t += 5); })();
  const control = createDeviceControl({ web, log: async event => { events.push(event); }, sleep: noSleep, now: clock });
  await control.observe();
  await control.send('tap', { ref: 'e1' });
  await control.send('type', { ref: 'e2', text: '12345678900' });
  await control.send('navigate', { url: 'https://app.test/consultas?token=abc' });
  await control.send('scroll', { direction: 'down' });
  assert.deepEqual(events.map(event => event.message), ['Tocou em "Entrar"', 'Digitou no campo CPF', 'Abriu /consultas', 'Rolou para baixo']);
  assert.deepEqual(events[0].detail.target, { ref: 'e1', role: 'button', label: 'Entrar', rect: rect(10, 100) });
  assert.deepEqual(events[0].detail.screen, { w: 400, h: 800 });
  assert.equal(events[2].detail.url, 'https://app.test/consultas');
  assert.ok(events.every(event => event.channel === 'activity' && event.detail.ok === true && Number.isInteger(event.detail.ms)));
  assert.doesNotMatch(JSON.stringify(events), /12345678900|token=abc/);
  const failing = createDeviceControl({ web: fakeAdapter(login, { tap: async () => { throw Object.assign(new Error(), { code: 'ELEMENT_NOT_ACTIONABLE' }); } }), log: async event => { events.push(event); }, sleep: noSleep });
  await failing.observe();
  await assert.rejects(failing.send('tap', { ref: 'e1' }), { code: 'ELEMENT_NOT_ACTIONABLE' });
  assert.deepEqual([events.at(-1).severity, events.at(-1).detail.ok], ['warn', false]);
  const before = events.length;
  await control.observe();
  assert.equal(events.length, before, 'observar não muda nada e não vira atividade');
});

test('a linha de atividade passa pelo esquema real do log da sessão', async t => {
  const root = await fixture(t);
  const store = createLogStore({ sessionRoot: root, sessionId: 'sessao-1' });
  const control = createDeviceControl({ web: fakeAdapter(login), log: event => store.append(event), sleep: noSleep });
  await control.observe();
  await control.send('tap', { ref: 'e1' });
  await control.send('navigate', { url: 'https://app.test/a?b=1' });
  const [tap, navigate] = await store.query({ channel: 'activity' });
  assert.equal(tap.message, 'Tocou em "Entrar"');
  assert.equal(navigate.detail.url, 'https://app.test/a');
  await assert.rejects(store.append({ channel: 'activity', severity: 'info', message: 'x', ts: new Date().toISOString() }), { code: 'LOG_RECORD_INVALID' });
  await assert.rejects(store.append({ channel: 'activity', severity: 'info', message: 'x', ts: new Date().toISOString(), detail: { verb: 'tap', ok: true, ms: 1, text: 'vazou' } }), { code: 'LOG_RECORD_INVALID' });
  for (const verb of ['start', 'refused', 'engage', 'unlock', 'reconnect']) await store.append({ channel: 'activity', severity: verb === 'refused' ? 'warn' : 'info', message: 'nota do agente', ts: new Date().toISOString(), detail: { verb } });
  await store.close();
});

test('rolar até o texto: acha, para no fim do conteúdo ou no limite', async () => {
  const pages = ['Início', 'Meio', 'Fim'];
  const make = (reach) => {
    let at = 0;
    const adapter = fakeAdapter(() => [node('t', 'text', reach(at), rect(10, 400))], { scroll: async () => { at = Math.min(at + 1, pages.length - 1); } });
    return createDeviceControl({ web: adapter, sleep: noSleep });
  };
  assert.deepEqual(await make(at => pages[at]).send('scroll', { direction: 'down', until: { text: 'fim' } }).then(({ motivo, rolagens }) => ({ motivo, rolagens })), { motivo: 'ACHADO', rolagens: 2 });
  assert.equal((await make(at => pages[at]).send('scroll', { direction: 'down', until: { text: 'inexistente' }, maxScrolls: 20 })).motivo, 'FIM_DO_CONTEUDO');
  assert.equal((await make(at => ['Apagar conta', 'Ajuda', 'Pagar'][at]).send('scroll', { direction: 'down', until: { text: 'Pagar' } })).rolagens, 2);
  let n = 0;
  const endless = createDeviceControl({ web: fakeAdapter(() => [node('t', 'text', `linha ${n}`, rect(10, 400))], { scroll: async () => { n++; } }), sleep: noSleep });
  assert.equal((await endless.send('scroll', { direction: 'down', until: { text: 'x' }, maxScrolls: 3 })).motivo, 'LIMITE');
});

test('esperar: acha o texto, espera sumir, exige tela parada e carregada, e no tempo esgotado devolve a última leitura', async () => {
  let t = 0; let step = 0;
  const clock = { now: () => t, sleep: async ms => { t += ms; step++; } };
  const web = fakeAdapter(() => step >= 2 ? [node('1', 'button', 'Pronto', rect(0, 100))] : [node('9', 'text', 'Carregando', rect(0, 100))]);
  const control = createDeviceControl({ web, ...clock });
  assert.deepEqual(await control.wait({ for: { text: 'pronto' }, timeoutMs: 5000, intervalMs: 500 }), { ok: true, achado: 'button "Pronto"' });
  step = 0;
  assert.equal((await control.wait({ for: { text: 'Carregando', gone: true }, intervalMs: 500 })).ok, true);
  const late = await control.wait({ for: { text: 'nunca' }, timeoutMs: 1000, intervalMs: 500 });
  assert.deepEqual([late.ok, late.motivo], [false, 'TIMEOUT']);
  assert.match(late.resumo, /^\[e\d+\] button "Pronto"/, 'diz o que há na tela, com a referência para agir');
  assert.equal((await control.send('tap', { ref: /e\d+/.exec(late.resumo)[0] })).ok, true);
  step = 5; web.loading = true;
  assert.equal((await control.wait({ for: { idle: true }, timeoutMs: 1500, intervalMs: 500 })).ok, false, 'página ainda carregando não é parada');
  web.loading = false;
  assert.equal((await control.wait({ for: { idle: true }, timeoutMs: 1500, intervalMs: 500 })).ok, true);
  assert.throws(() => control.wait({ for: {} }), { code: 'ARGUMENT_INVALID' });
});

test('pedido destrutivo do agente chega à pessoa: o código só vale depois do sim, nunca depois do não, vale uma vez, expira e o mesmo pedido não vira dois', async () => {
  const removed = [], asked = [];
  let clock = 0;
  const operations = { via: 'adb', appId: 'app.exemplo', 'app.uninstall': { run: async params => { removed.push(params.app); } } };
  const control = createDeviceControl({ web: fakeAdapter(login), operations, sleep: noSleep, now: () => clock, ask: request => asked.push(request), newToken: (() => { let n = 0; return () => `cod-${++n}`; })() });
  const uninstall = (/** @type {any} */ extra = {}) => control.operate('app', 'uninstall', { params: {}, ...extra });
  const first = await uninstall().catch(error => error);
  assert.equal(first.code, 'CONFIRMATION_REQUIRED');
  assert.match(first.details.reason, /cod-1/);
  await uninstall().catch(() => {});
  assert.deepEqual(asked, [{ id: 'cod-1', op: 'uninstall', app: 'app.exemplo' }, { id: 'cod-1', op: 'uninstall', app: 'app.exemplo' }], 'a mesma pergunta volta à janela com o mesmo código');
  await assert.rejects(uninstall({ confirm: 'cod-1' }), { code: 'CONFIRMATION_REQUIRED' }, 'sem o sim da pessoa o código não vale');
  assert.equal(removed.length, 0);
  assert.deepEqual(control.deny('cod-1'), { granted: false });
  assert.throws(() => control.grant('cod-1'), { code: 'ARGUMENT_INVALID' });
  await uninstall().catch(() => {});
  assert.equal(asked.at(-1).id, 'cod-2');
  assert.deepEqual(control.grant('cod-2'), { granted: true });
  await assert.rejects(uninstall({ params: { app: 'outro.app' }, confirm: 'cod-2' }), { code: 'CONFIRMATION_REQUIRED' });
  await uninstall({ confirm: 'cod-2' });
  assert.deepEqual(removed, ['app.exemplo']);
  await assert.rejects(uninstall({ confirm: 'cod-2' }), { code: 'CONFIRMATION_REQUIRED' }, 'o código vale uma vez');
  await uninstall().catch(() => {});
  control.grant(asked.at(-1).id);
  clock += 2 * 60 * 1000 + 1;
  await assert.rejects(uninstall({ confirm: asked.at(-1).id }), { code: 'CONFIRMATION_REQUIRED' }, 'depois de dois minutos o sim não vale mais');
  assert.equal(removed.length, 1);
});

test('operação do aparelho que apaga dados pede à pessoa pelo app da sessão; o que a pessoa faz na tela não entra na atividade do agente', async () => {
  const asked = [], events = [], cleared = [];
  const operations = { via: 'adb', appId: 'br.com.banco', 'app.clear_data': { run: async params => { cleared.push(params.app); } } };
  const control = createDeviceControl({ web: fakeAdapter(login), operations, sleep: noSleep, ask: request => asked.push(request), log: async event => { events.push(event); }, newToken: () => 'cod-9' });
  await assert.rejects(control.operate('app', 'clear_data', { params: {} }), { code: 'CONFIRMATION_REQUIRED' });
  assert.deepEqual(asked, [{ id: 'cod-9', op: 'clear_data', app: 'br.com.banco' }]);
  control.grant('cod-9');
  await control.operate('app', 'clear_data', { params: {}, confirm: 'cod-9' });
  assert.deepEqual(cleared, ['br.com.banco']);
  assert.equal(events.length, 1);
  await assert.rejects(control.operate('app', 'clear_data', { params: {} }, { by: 'person' }), { code: 'CONFIRMATION_REQUIRED' });
  control.grant(asked.at(-1).id);
  await control.operate('app', 'clear_data', { params: {}, confirm: asked.at(-1).id }, { by: 'person' });
  await control.observe();
  await control.send('tap', { at: { x: 5, y: 6 } }, { by: 'person' });
  assert.equal(events.length, 1, 'toque e operação da pessoa não viram linha do agente');
});

test('o toque do agente por ponto leva o ponto na atividade para a tela realçar; o toque num elemento leva o retângulo dele', async () => {
  const events = [];
  const control = createDeviceControl({ web: fakeAdapter(login), sleep: noSleep, log: async event => { events.push(event); } });
  await control.observe();
  await control.send('tap', { at: { x: 40, y: 50 }, check: false });
  await control.send('tap', { ref: 'e1', check: false });
  assert.deepEqual(events[0].detail.at, { x: 40, y: 50 });
  assert.equal(events[0].detail.target, undefined);
  assert.deepEqual(events[1].detail.target.rect, rect(10, 100));
  assert.equal(events[1].detail.at, undefined);
});

test('capacidades dizem por que o controle não está pronto, o que o modo limitado perde e quando ele está aberto na rede', () => {
  const native = { ...fakeAdapter(login), state: () => 'blocked', problem: () => 'IOS_DEVICE_USB_REQUIRED', reason: () => 'iPhone fora do alcance', fallbackCode: () => 'WDA_NO_SIGNING_TEAM', openOnNetwork: () => true, mode: () => 'mirroring' };
  const seen = createDeviceControl({ native, platform: 'ios' }).capabilities();
  assert.deepEqual([seen.state, seen.code, seen.reason, seen.modeCode, seen.openOnNetwork, seen.mode], ['blocked', 'IOS_DEVICE_USB_REQUIRED', 'iPhone fora do alcance', 'WDA_NO_SIGNING_TEAM', true, 'mirroring']);
  const ready = createDeviceControl({ native: { ...fakeAdapter(login), state: () => 'ready' }, platform: 'ios' }).capabilities();
  assert.deepEqual(['code', 'reason', 'modeCode', 'openOnNetwork'].map(key => key in ready), [false, false, false, false]);
});

test('digitar sem a árvore mudar não afirma "não mudou" (o texto pode estar onde a leitura não alcança); tocar sem mudar afirma', async () => {
  const web = fakeAdapter(login);
  const control = createDeviceControl({ web, platform: 'android', sleep: noSleep });
  const seen = await control.observe();
  const cpf = seen.text.match(/\[(e\d+)\] textbox "CPF"/)[1];
  const entrar = seen.text.match(/\[(e\d+)\] button "Entrar"/)[1];
  assert.equal('mudou' in await control.send('type', { ref: cpf, text: '1' }), false);
  assert.equal((await control.send('tap', { ref: entrar })).mudou, false);
});

/** A login screen with the keyboard up over the bottom: `open` is whether the keyboard is on screen now, and the button sits under it until it goes away. */
function keyboardScene(state) {
  const scene = () => [node('f', 'textbox', 'Senha', rect(10, 300, 300, 40), { actions: ['type'], source: 'native' }), node('t', 'text', 'Bem-vindo', rect(10, 20, 200, 30), { actions: [], source: 'native' }),
    node('b', 'button', 'Acessar', state.open ? rect(10, 520, 300, 40) : rect(10, 400, 300, 40), { source: 'native' }),
    ...(state.open ? [node('k', 'keyboard', 'Teclado', rect(0, 500, 400, 300), { actions: [], source: 'native' })] : [])];
  return scene;
}

test('o toque no que o teclado cobre fecha o teclado, lê o elemento de novo e toca onde ele está agora', async () => {
  const state = { open: true, dismissed: 0 };
  const native = fakeAdapter(keyboardScene(state), { dismissKeyboard: async () => { state.dismissed++; state.open = false; } });
  const control = createDeviceControl({ native, platform: 'ios', sleep: noSleep });
  const seen = await control.observe({ format: 'json' });
  const button = seen.nodes.find(item => item.name === 'Acessar');
  await control.send('tap', { ref: button.ref, obs: seen.obs });
  assert.equal(state.dismissed, 1);
  const [, key, args] = native.calls.at(-1);
  assert.equal(key, 'b');
  assert.equal(native.calls.filter(call => call[0] === 'tap').length, 1, 'um toque só, no botão');
});

test('sem jeito de fechar o teclado pela plataforma, toca num ponto inerte da página; se o elemento segue coberto, recusa e não toca em nada', async () => {
  const state = { open: true };
  const inertTapped = [];
  const native = fakeAdapter(keyboardScene(state), { tap: async (entry) => { if (entry.key === 't') { inertTapped.push(entry.key); state.open = false; } else inertTapped.push(`outro:${entry.key}`); } });
  const control = createDeviceControl({ native, platform: 'ios', sleep: noSleep });
  const seen = await control.observe({ format: 'json' });
  await control.send('tap', { ref: seen.nodes.find(item => item.name === 'Acessar').ref, obs: seen.obs });
  assert.deepEqual(inertTapped, ['t', 'outro:b']);
  const stuck = { open: true };
  const calls = [];
  const never = fakeAdapter(keyboardScene(stuck), { tap: async entry => { calls.push(entry.key); } });
  const refused = createDeviceControl({ native: never, platform: 'ios', sleep: noSleep });
  const view = await refused.observe({ format: 'json' });
  await assert.rejects(refused.send('tap', { ref: view.nodes.find(item => item.name === 'Acessar').ref, obs: view.obs }), { code: 'TARGET_COVERED' });
  assert.ok(!calls.includes('b'), 'o botão não foi tocado');
});

test('elemento que o teclado não cobre é tocado direto, sem fechar nada', async () => {
  const state = { open: true, dismissed: 0 };
  const native = fakeAdapter(keyboardScene(state), { dismissKeyboard: async () => { state.dismissed++; } });
  const control = createDeviceControl({ native, platform: 'ios', sleep: noSleep });
  const seen = await control.observe({ format: 'json' });
  await control.send('tap', { ref: seen.nodes.find(item => item.name === 'Bem-vindo').ref, obs: seen.obs });
  assert.equal(state.dismissed, 0);
});

test('a página que se move quando o teclado abre: o toque vai para onde o elemento está agora, não para onde estava na última leitura', async () => {
  const state = { open: false };
  const scene = () => [node('b', 'button', 'Acessar', state.open ? rect(10, 200, 300, 40) : rect(10, 400, 300, 40), { source: 'native' }),
    node('o', 'button', 'Outro', state.open ? rect(10, 400, 300, 40) : rect(10, 600, 300, 40), { source: 'native' }),
    ...(state.open ? [node('k', 'keyboard', 'Teclado', rect(0, 600, 400, 200), { actions: [], source: 'native' })] : [])];
  const placesTapped = [];
  const native = fakeAdapter(scene, { tap: async entry => { placesTapped.push([entry.key, entry.rect.y]); } });
  const control = createDeviceControl({ native, platform: 'android', sleep: noSleep });
  const seen = await control.observe({ format: 'json' });
  state.open = true;
  await control.send('tap', { ref: seen.nodes.find(item => item.name === 'Acessar').ref, obs: seen.obs });
  assert.deepEqual(placesTapped, [['b', 200]]);
});

test('toque ao vivo: a capacidade só existe quando algum adaptador segue o dedo e ainda pode; o evento vai direto ao adaptador, sem esperar a fila', async () => {
  const seen = [];
  const live = { value: true };
  const native = fakeAdapter(login, { touch: async (phase, x, y) => { seen.push([phase, x, y]); }, liveTouch: () => live.value });
  const control = createDeviceControl({ native, platform: 'android', sleep: noSleep });
  assert.equal(control.capabilities().liveTouch, true);
  let release;
  native.tap = () => new Promise(resolve => { release = resolve; });
  const slow = control.send('tap', { at: { x: 1, y: 1 }, check: false });
  await control.touch({ phase: 'down', x: 5, y: 6 });
  await control.touch({ phase: 'move', x: 7, y: 8 });
  assert.deepEqual(seen, [['down', 5, 6], ['move', 7, 8]]);
  release(); await slow;
  live.value = false;
  assert.equal(control.capabilities().liveTouch, false);
  assert.throws(() => control.touch({ phase: 'up', x: 1, y: 1 }), error => error.code === 'OPERATION_UNSUPPORTED' && /ao soltar/.test(error.details.reason));
  const plain = createDeviceControl({ native: fakeAdapter(login), platform: 'ios', sleep: noSleep });
  assert.equal(plain.capabilities().liveTouch, false);
  assert.throws(() => plain.touch({ phase: 'down', x: 1, y: 1 }), error => error.code === 'OPERATION_UNSUPPORTED');
});

test('toque da pessoa não espera a leitura do agente: segue na hora e na ordem dos gestos dela', async () => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const adapter = fakeAdapter(login);
  adapter.observe = async () => { await held; return { screen, nodes: login() }; };
  const control = createDeviceControl({ native: adapter, sleep: noSleep });
  const reading = control.observe({});
  await control.send('tap', { at: { x: 5, y: 5 }, check: false }, { by: 'person' });
  await control.send('type', { text: 'abc', check: false }, { by: 'person' });
  assert.deepEqual(adapter.calls.map(([op]) => op), ['tap', 'type'], 'os gestos da pessoa saíram com a leitura do agente ainda presa, na ordem');
  let agentDone = false;
  const agentTap = control.send('tap', { at: { x: 5, y: 5 }, check: false }).then(() => { agentDone = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(agentDone, false, 'a ação do agente continua atrás da leitura dele');
  release();
  await reading; await agentTap;
  assert.equal(agentDone, true);
});

test('esperar respeita o prazo mesmo quando uma leitura da tela demora: responde no tempo e libera a fila', async () => {
  let slow = false;
  const web = fakeAdapter(() => [node('9', 'text', 'Carregando', rect(0, 100))]);
  const observe = web.observe;
  web.observe = async options => { if (slow) await new Promise(resolve => setTimeout(resolve, 5000)); return observe(options); };
  const control = createDeviceControl({ web, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)) });
  await control.observe();
  slow = true;
  const started = Date.now();
  const late = await control.wait({ for: { text: 'nunca' }, timeoutMs: 200, intervalMs: 100 });
  assert.deepEqual([late.ok, late.motivo], [false, 'TIMEOUT']);
  assert.ok(Date.now() - started < 1000, `respondeu em ${Date.now() - started} ms`);
});

test('agir pelo nome acha o elemento na leitura da própria ação; nome que não existe ou se repete devolve as opções sem tocar em nada', async () => {
  let reads = 0;
  const web = fakeAdapter(() => [...login(), node('3', 'button', 'Entrar com Google', rect(10, 300))]);
  const observe = web.observe; web.observe = async options => { reads++; return observe(options); };
  const control = createDeviceControl({ web, sleep: noSleep });
  const done = await control.send('tap', { target: 'entrar' });
  assert.equal(done.ok, true);
  assert.deepEqual(web.calls.map(([op, key]) => [op, key]), [['tap', '1']], 'o nome exato vence o que só contém o texto');
  assert.equal(reads, 3, 'uma leitura antes (que também acha o elemento), uma depois e a segunda olhada antes de dizer que nada mudou');
  assert.equal((await control.send('tap', { target: 'com Google' })).ok, true, 'um só contém o texto: é ele');
  const unknown = await control.send('tap', { target: 'Sair' });
  assert.deepEqual([unknown.ok, unknown.ask, unknown.options.map(option => option.name)], [false, 'NOT_FOUND', ['button "Entrar"', 'textbox "CPF"', 'button "Entrar com Google"']]);
  web.scene = () => [node('1', 'button', 'Salvar', rect(10, 100)), node('2', 'button', 'Salvar', rect(10, 200))];
  const twice = await control.send('tap', { target: 'Salvar' });
  assert.equal(twice.ask, 'AMBIGUOUS');
  assert.equal(twice.options.length, 2);
  assert.equal(web.calls.length, 2, 'nada foi tocado quando não deu para saber qual');
});

/** A page with "Avançar" out of view: `reveal` brings it in, as the real page does. */
function longPage({ onScreen, buttons = ['9'] } = {}) {
  let shown = false;
  const below = () => buttons.map((key, index) => node(key, 'button', 'Avançar', rect(10, shown ? 700 : 1500 + index * 100)));
  const web = fakeAdapter(login, { onScreen, observe: async ({ scope }) => ({ screen, nodes: [...login(), ...(shown || scope === 'all' ? below() : [])] }), reveal: async () => { shown = true; } });
  web.tap = async entry => { web.calls.push(['tap', entry.key, entry.rect.y]); };
  return web;
}

test('botão fora da tela é achado pelo nome; no iPhone, onde o toque é na tela, a página o traz antes e o toque vai para o lugar novo', async () => {
  const inside = longPage();
  assert.equal((await createDeviceControl({ web: inside, sleep: noSleep }).send('tap', { target: 'Avançar' })).ok, true);
  assert.deepEqual(inside.calls, [['tap', '9', 1500]], 'a própria página rola até ele');
  const phone = longPage({ onScreen: true });
  assert.equal((await createDeviceControl({ web: phone, sleep: noSleep }).send('tap', { target: 'Avançar' })).ok, true);
  assert.deepEqual(phone.calls, [['tap', '9', 700]]);
  const two = longPage({ buttons: ['8', '9'] });
  assert.equal((await createDeviceControl({ web: two, sleep: noSleep }).send('tap', { target: 'Avançar' })).ask, 'NOT_FOUND', 'dois iguais fora da tela: nenhum é tocado');
  assert.deepEqual(two.calls, []);
});

test('elemento desativado da tela do sistema não recebe o toque; se ele se ativa logo, recebe', async () => {
  let looks = 0, wakes = Infinity;
  const native = fakeAdapter(() => [node(undefined, 'button', 'recibo.jpg', rect(10, 100), { source: 'native', state: ++looks > wakes ? {} : { disabled: true } })]);
  const control = createDeviceControl({ native, sleep: noSleep });
  await assert.rejects(control.send('tap', { target: 'recibo.jpg' }), { code: 'ELEMENT_NOT_ACTIONABLE' });
  assert.deepEqual(native.calls, []);
  wakes = looks + 1;
  assert.equal((await control.send('tap', { target: 'recibo.jpg' })).ok, true);
});

test('esperar: enquanto o app mostra que está processando a espera continua, e "Processando" não passa pelo diálogo esperado', async () => {
  let t = 0;
  const working = { ...node('5', 'dialog', 'Processando...', rect(0, 0)), actions: [], children: [{ ...node('6', 'text', 'Processando...', rect(0, 0)), actions: [] }] };
  const answer = { ...node('7', 'dialog', 'Enviado', rect(0, 0)), children: [node('8', 'button', 'Ok', rect(10, 10))] };
  const make = until => createDeviceControl({ web: fakeAdapter(() => t < until ? [working] : [answer]), now: () => t, sleep: async ms => { t += ms; } });
  assert.equal((await make(25000).wait({ for: { text: 'Processando', gone: true } })).ok, true);
  t = 0;
  const met = await make(25000).wait({ for: { role: 'dialog' } });
  assert.deepEqual([met.ok, met.achado], [true, 'dialog "Enviado"']);
  t = 0;
  assert.equal((await make(25000).wait({ for: { text: 'Enviado' }, timeoutMs: 3000 })).ok, false, 'o tempo pedido vale');
  t = 0;
  assert.equal((await make(Infinity).wait({ for: { text: 'Enviado' } })).ok, false);
  assert.ok(t <= 62000, `tem fim: ${t}`);
});

test('digitar e limpar não leem a tela antes e depois: o campo sempre muda e o resultado não depende disso', async () => {
  let reads = 0;
  const web = fakeAdapter(login, { clear: async () => {} });
  const observe = web.observe; web.observe = async options => { reads++; return observe(options); };
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  reads = 0;
  await control.send('type', { text: 'ana' });
  await control.send('type', { ref: 'e2', text: 'ana' });
  await control.send('clear', { ref: 'e2' });
  assert.equal(reads, 0);
  await control.send('tap', { ref: 'e1' });
  assert.equal(reads, 3, 'tocar ainda diz se a tela mudou, com uma segunda olhada antes de dizer que não');
});

test('esperar olha de novo logo e só espaça enquanto a tela não muda; a tela parada é julgada no ritmo pedido', async () => {
  let t = 0; const pauses = [];
  const web = fakeAdapter(() => [node('9', 'text', 'Carregando', rect(0, 100))]);
  const control = createDeviceControl({ web, now: () => t, sleep: async ms => { pauses.push(ms); t += ms; } });
  await control.wait({ for: { text: 'nunca' }, timeoutMs: 2000, intervalMs: 500 });
  assert.deepEqual(pauses.slice(0, 4), [100, 200, 400, 500]);
  pauses.length = 0;
  web.scene = () => [node('1', 'button', 'Pronto', rect(0, 100))];
  await control.wait({ for: { idle: true }, timeoutMs: 2000, intervalMs: 500 });
  assert.ok(pauses.every(ms => ms === 500), `idle no ritmo pedido: ${pauses}`);
});

test('o controle que recomeça com as mesmas referências continua a contagem de leituras e aceita o ref lido antes', async () => {
  const refs = createRefTable();
  const first = createDeviceControl({ web: fakeAdapter(login), refs, sleep: noSleep });
  assert.match((await first.observe()).text, /^obs 1 /);
  const second = createDeviceControl({ web: fakeAdapter(login), refs, sleep: noSleep });
  const again = await second.observe();
  assert.match(again.text, /^obs 2 /);
  assert.equal((await second.send('tap', { ref: 'e1', obs: 2 })).ok, true);
});

test('tocar só diz que a tela mudou quando as duas leituras ao redor do toque deram certo', async () => {
  let reads = 0;
  let failFrom = Infinity;
  let gapFrom = Infinity;
  const web = fakeAdapter(login, { observe: async () => { reads += 1; if (reads >= failFrom) throw new Error('agente caiu'); return { screen, nodes: reads % 2 ? login() : login().slice(1), partial: reads >= gapFrom ? [{ part: 'native.tree', reason: 'falhou' }] : undefined }; } });
  const control = createDeviceControl({ web, sleep: noSleep });
  await control.observe();
  failFrom = reads + 2;
  const lost = await control.send('tap', { ref: 'e1' });
  assert.deepEqual([lost.ok, lost.confirmado, 'mudou' in lost], [true, false, false]);
  failFrom = Infinity;
  gapFrom = reads + 2;
  const partial = await control.send('tap', { ref: 'e1' });
  assert.deepEqual([partial.confirmado, 'mudou' in partial], [false, false]);
});

test('tocar por nome não envelhece o que o agente leu: o ref e o obs seguem valendo com a tela igual, e morrem só se o elemento sumiu', async () => {
  let page = login;
  const control = createDeviceControl({ web: fakeAdapter(() => page()), sleep: noSleep });
  const read = await control.observe();
  const cpf = read.text.match(/\[(e\d+)\] textbox "CPF"/)[1];
  const named = await control.send('tap', { target: 'Entrar' });
  assert.equal(named.obs, read.obs);
  assert.equal((await control.send('tap', { ref: cpf, obs: read.obs })).ok, true);
  assert.match((await control.observe()).text, /^obs 2 /);
  page = () => [node('1', 'button', 'Entrar', rect(10, 100))];
  await control.send('tap', { target: 'Entrar' });
  const lost = await control.send('tap', { ref: cpf });
  assert.deepEqual([lost.ok, lost.ask], [false, 'NOT_FOUND']);
});

test('controle caído ou abrindo nunca vira OPERATION_UNSUPPORTED: a observação devolve o erro do controle', async () => {
  const down = Object.assign(new Error(), { code: 'WDA_UNAVAILABLE', details: { reason: 'a sessão terminou' } });
  const native = { observe: async () => { throw down; } };
  const web = { observe: async () => { throw Object.assign(new Error(), { code: 'WEBVIEW_NOT_DEBUGGABLE' }); } };
  await assert.rejects(createDeviceControl({ native, web, platform: 'ios' }).observe(), { code: 'WDA_UNAVAILABLE' });
});

test('capabilities com o controle preparando ou bloqueado: as operações do aparelho não esperam por ele, o resto fica indisponível com o motivo', () => {
  for (const state of ['preparing', 'blocked', 'failed']) {
    const native = { tap() {}, observe() {}, state: () => state, reason: () => 'motivo real' };
    const { ops, operations } = createDeviceControl({ native, platform: 'ios', operations: { via: 'x', 'app.launch': { run() {} } } }).capabilities();
    assert.deepEqual([ops.tap.via, ops.tap.notReady, ops.tap.reason], [null, true, 'motivo real'], state);
    assert.equal(operations['app.launch'].via, 'x');
  }
});

test('esperar sumir: a página que já foi lida e agora falhou não prova que o elemento saiu', async () => {
  let t = 0;
  const web = fakeAdapter(login), native = fakeAdapter(() => [{ ...node(undefined, 'button', 'Voltar', rect(0, 0)), source: 'native', id: 'back' }]);
  const control = createDeviceControl({ native, web, now: () => t, sleep: async ms => { t += ms; } });
  await control.observe();
  const read = web.observe;
  web.observe = async () => { throw Object.assign(new Error(), { code: 'WEBVIEW_NOT_DEBUGGABLE' }); };
  const lost = await control.wait({ for: { text: 'Entrar', gone: true }, timeoutMs: 1000, intervalMs: 500 });
  assert.deepEqual([lost.ok, lost.naoLido], [false, 'WEBVIEW_NOT_DEBUGGABLE']);
  web.observe = read; web.scene = () => [];
  assert.equal((await control.wait({ for: { text: 'Entrar', gone: true }, timeoutMs: 1000, intervalMs: 500 })).ok, true);
});

test('o nome escolhe o que se pode tocar, dentro do diálogo aberto primeiro, sem ligar para acento ou espaço; empate diz onde cada um está', async () => {
  const label = (key, name, at) => node(key, 'text', name, at, { actions: [] });
  let page = () => [label('1', 'Confirmação', rect(0, 0)), node('2', 'button', 'Confirmação', rect(0, 100)), node('3', 'button', 'Confirmação de dados', rect(0, 200))];
  const web = fakeAdapter(() => page());
  const control = createDeviceControl({ web, sleep: noSleep });
  const touched = async target => { const done = await control.send('tap', { target }); return done.ok ? web.calls.at(-1)[1] : done; };
  assert.equal(await touched('confirmacao'), '2');
  page = () => [node('4', 'listitem', undefined, rect(0, 0), { children: [label('5', 'Meus  dados', rect(5, 5))] }), label('6', 'Meus dados', rect(0, 300))];
  assert.equal(await touched('meus dados'), '4', 'a linha tocável com esse texto dentro vence o texto solto');
  page = () => [node('7', 'button', 'Continuar', rect(0, 0)), node('8', 'dialog', 'Aviso', rect(0, 100, 300, 300), { actions: [], children: [node('9', 'button', 'Continuar', rect(0, 200))] })];
  assert.equal(await touched('Continuar'), '9');
  page = () => [label('a', 'Casa', rect(0, 0)), node('b', 'button', 'Editar', rect(0, 50)), label('c', 'Trabalho', rect(0, 400)), node('d', 'button', 'Editar', rect(0, 450))];
  const tie = await touched('Editar');
  assert.deepEqual([tie.ask, tie.options.map(option => option.name)], ['AMBIGUOUS', ['button "Editar" (perto de "Casa", em 50,70)', 'button "Editar" (perto de "Trabalho", em 50,470)']]);
});

test('esperar: uma leitura perdida não encerra a espera; o controle que segue falhando é dito', async () => {
  let t = 0, broken = 2;
  const web = fakeAdapter(login), read = web.observe;
  web.observe = async () => { if (broken-- > 0) throw Object.assign(new Error(), { code: 'WDA_UNAVAILABLE' }); return read(); };
  const control = createDeviceControl({ web, now: () => t, sleep: async ms => { t += ms; } });
  assert.equal((await control.wait({ for: { text: 'Entrar' } })).ok, true);
  broken = 1000;
  await assert.rejects(control.wait({ for: { text: 'Entrar' } }), { code: 'WDA_UNAVAILABLE' });
});

test('depois de uma ação, o elemento da tela que ainda abre é esperado; sem ação antes, a falta é dita na hora', async () => {
  let looks = 0, opened = false;
  const web = fakeAdapter(() => { looks += 1; return opened && looks > 6 ? [node('9', 'button', 'Pedido 03', rect(10, 100))] : login(); });
  web.tap = async (entry, args) => { opened = true; looks = 0; web.calls.push(['tap', entry?.key, args]); };
  const control = createDeviceControl({ web, sleep: noSleep });
  assert.equal((await control.send('tap', { target: 'Pedido 03' })).ask, 'NOT_FOUND');
  assert.equal(looks, 2, 'o que se vê e, uma vez, o que está fora da tela');
  assert.equal((await control.send('tap', { target: 'Entrar' })).ok, true);
  assert.equal((await control.send('tap', { target: 'Pedido 03' })).ok, true);
  assert.deepEqual(web.calls.map(([, key]) => key), ['1', '9']);
  assert.equal((await control.send('tap', { target: 'Não existe' })).ask, 'NOT_FOUND', 'a espera tem fim');
});
