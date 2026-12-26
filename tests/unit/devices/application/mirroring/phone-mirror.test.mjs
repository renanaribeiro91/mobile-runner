import assert from 'node:assert/strict';
import test from 'node:test';
import { createPhoneMirror } from '../../../../../src/contexts/devices/application/mirroring/phone-mirror.mjs';
import { mirroredPhones, phonesMeant } from '../../../../../src/contexts/devices/domain/mirroring/mirrored-phones.mjs';
import { createWindowTasks } from '../../../../../src/contexts/agents/application/window-tasks.mjs';

const android = (id, extra = {}) => ({ id, platform: 'android', name: `Celular ${id}`, connection: 'usb', ready: true, ...extra });
const iphone = (id, extra = {}) => ({ id, platform: 'ios', name: `iPhone ${id}`, connection: 'wifi', ready: true, ...extra });
const turn = () => new Promise(resolve => setImmediate(resolve));
const until = async check => { for (let i = 0; i < 500; i++) { if (check()) return; await turn(); } assert.fail('não aconteceu a tempo'); };

/** The mirror with every stream in hand: `streams` holds what each phone opened, in order. */
function mirror({ phones = [android('a'), android('b')], sessionAgent = () => undefined, reach, automatorAllowed, windowAnswer = async () => ({}), wait = () => turn() } = {}) {
  const state = { phones, looks: 0 }, streams = [], posted = [], agents = [], asked = [];
  const stream = (id, emit) => { const item = { id, emit, stopped: false, stop() { item.stopped = true; } }; streams.push(item); return item; };
  const subject = createPhoneMirror({
    list: async () => { state.looks++; return state.phones; },
    androidStream: async (id, emit) => stream(id, emit),
    mirroringStream: emit => stream('mirroring', emit),
    agentStream: ({ emit }) => stream('agent', emit),
    cableStream: (name, emit) => stream(`cabo:${name}`, emit), reach, automatorAllowed, sessionAgent, createAgent: id => { const agent = { id, stopped: false, screen: async () => ({ url: 'http://127.0.0.1:9100', width: 390, height: 844 }), stop: async options => { agent.stopped = true; agent.stopOptions = options; } }; agents.push(agent); return agent; },
    post: (id, frame) => posted.push({ id, ...frame }), askWindow: async request => { asked.push(request); return windowAnswer(request); }, wait,
  });
  return { subject, state, streams, posted, agents, asked, kinds: id => posted.filter(frame => frame.id === id).map(frame => frame.kind) };
}
const code = expected => error => error.code === expected;

test('só telefones de verdade entram, os prontos primeiro, e o que não está pronto diz o que falta', () => {
  const phones = mirroredPhones({
    android: [{ id: 'emulator-5554', name: 'Emulador', state: 'ATTACHED' }, { id: 'x1', name: 'Galaxy_S23', state: 'UNAUTHORIZED', physical: true, connection: 'usb' }, { id: 'x2', name: 'Pixel_8', state: 'ATTACHED', physical: true, connection: 'wifi' }],
    ios: [{ id: 'sim', name: 'iPhone 17', state: 'ATTACHED' }],
  });
  assert.deepEqual(phones.map(phone => [phone.name, phone.ready]), [['Pixel 8', true], ['Galaxy S23', false]]);
  assert.match(phones[1].missing, /Permitir/);
});

test('um celular é achado pelo id, pelo nome ou pelo tipo', () => {
  const phones = [android('a'), iphone('b')];
  assert.deepEqual(phonesMeant(phones, 'iphone').map(phone => phone.id), ['b']);
  assert.deepEqual(phonesMeant(phones, 'android').map(phone => phone.id), ['a']);
  assert.deepEqual(phonesMeant(phones, 'celular A').map(phone => phone.id), ['a']);
  assert.equal(phonesMeant(phones).length, 2);
});

test('mostra dois lado a lado e recusa o terceiro', async () => {
  const { subject, streams } = mirror({ phones: [android('a'), android('b'), android('c')] });
  await subject.start('a'); await subject.start('b');
  await assert.rejects(subject.start('c'), code('MIRROR_LIMIT'));
  assert.deepEqual(streams.map(item => item.id), ['a', 'b']);
  subject.stopAll();
  assert.ok(streams.every(item => item.stopped));
});

test('dois pedidos ao mesmo tempo nunca passam do limite nem abrem o mesmo celular duas vezes', async () => {
  const { subject, streams } = mirror({ phones: [android('a'), android('b'), android('c')] });
  const results = await Promise.allSettled(['a', 'b', 'c'].map(id => subject.start(id)));
  assert.equal(results.filter(item => item.status === 'rejected').length, 1);
  await subject.start('a');
  await until(() => streams.filter(item => item.id === 'a').length === 2);
  assert.equal(streams.filter(item => item.id === 'a' && !item.stopped).length, 1);
  subject.stopAll();
});

test('o celular que cai volta sozinho e não derruba o outro', async () => {
  const { subject, state, streams, kinds } = mirror();
  await subject.start('a'); await subject.start('b');
  await until(() => streams.length === 2);
  streams[0].emit({ kind: 'h264', data: new Uint8Array([1]) });
  state.phones = [android('b')];
  streams[0].emit({ kind: 'end', reason: 'DEVICE_STREAM_ENDED' });
  await until(() => kinds('a').includes('lost'));
  assert.equal(streams[1].stopped, false);
  state.phones = [android('a'), android('b')];
  await until(() => streams.length === 3);
  assert.equal(streams[2].id, 'a');
  assert.ok(!kinds('b').includes('lost') && !kinds('a').includes('end'));
  subject.stopAll();
});

test('o que falta aparece enquanto espera, e remover encerra a espera', async () => {
  const { subject, state, streams, posted } = mirror();
  await subject.start('a');
  await until(() => streams.length === 1);
  state.phones = [android('a', { ready: false, missing: 'Desbloqueie o celular.' })];
  streams[0].emit({ kind: 'end' });
  await until(() => posted.some(frame => frame.kind === 'lost' && frame.text === 'Desbloqueie o celular.'));
  subject.stop('a');
  await turn(); await turn();
  const looks = state.looks;
  for (let i = 0; i < 20; i++) await turn();
  assert.equal(state.looks, looks);
  assert.equal(subject.has('a'), false);
});

test('sem imagem três vezes seguidas, diz o motivo e continua tentando: o lugar nunca se perde', async () => {
  const { subject, streams, posted } = mirror();
  await subject.start('a');
  for (let i = 1; i <= 6; i++) { await until(() => streams.length === i); streams[i - 1].emit({ kind: 'end', reason: 'DEVICE_STREAM_ENDED' }); }
  await until(() => streams.length === 7);
  assert.ok(posted.some(frame => frame.kind === 'lost' && frame.text));
  assert.ok(!posted.some(frame => frame.kind === 'end'));
  subject.stopAll();
});

test('o automatizador que não abre dá a vez ao app da Apple, e nada para de tentar', async () => {
  const { subject, streams, kinds } = mirror({ phones: [iphone('i')] });
  await subject.start('i');
  for (let i = 1; i <= 3; i++) { await until(() => streams.length === i); assert.equal(streams[i - 1].id, 'agent'); streams[i - 1].emit({ kind: 'end', reason: 'WDA_NO_SIGNING_TEAM' }); }
  await until(() => streams.length === 4);
  assert.equal(streams[3].id, 'mirroring');
  assert.ok(!kinds('i').includes('end'));
  assert.equal(subject.has('i'), true);
  subject.stopAll();
});

test('Android sem fio que o adb largou é chamado de novo pelo endereço', async () => {
  const asked = [];
  const { subject, state, streams } = mirror({ reach: async id => { asked.push(id); state.phones = [android('a')]; return true; } });
  await subject.start('a');
  await until(() => streams.length === 1);
  state.phones = [];
  streams[0].emit({ kind: 'end' });
  await until(() => streams.length === 2);
  assert.deepEqual(asked, ['a']);
  subject.stopAll();
});

test('o iPhone usa o agente da sessão quando há uma, e cede o dele a uma sessão que começa', async () => {
  let session;
  const { subject, agents, streams, kinds } = mirror({ phones: [iphone('i')], sessionAgent: () => session });
  await subject.start('i');
  await until(() => streams.length === 1);
  assert.equal(agents.length, 1);
  session = { screen: async () => ({ url: 'http://127.0.0.1:9200', width: 390, height: 844 }), stop: async () => assert.fail('o agente da sessão é da sessão') };
  subject.handOver('i');
  await until(() => streams.length === 2);
  assert.equal(agents[0].stopped, true);
  assert.equal(agents.length, 1);
  assert.ok(!kinds('i').includes('lost'));
  subject.stopAll();
});

test('mostrar um celular que a lista acabou de achar não procura de novo', async () => {
  const { subject, state } = mirror();
  await subject.phones();
  await subject.start('a');
  assert.equal(state.looks, 1);
  subject.stopAll();
});

test('celular sem autorização ou fora da lista diz o motivo em vez de abrir', async () => {
  const { subject } = mirror({ phones: [android('a', { ready: false, missing: 'Aceite a depuração USB.' })] });
  await assert.rejects(subject.start('a'), error => error.code === 'VIEW_UNAVAILABLE' && error.details.reason === 'Aceite a depuração USB.');
  await assert.rejects(subject.start('z'), code('DEVICE_UNREACHABLE'));
});

test('o agente pede à janela a mesma ação do botão, e pergunta quando há celulares demais', async () => {
  const showing = () => { const on = []; return async ({ device }) => ({ showing: [...on, ...(device ? [on[on.push(device) - 1]] : [])].filter((id, at, all) => all.indexOf(id) === at) }); };
  const two = mirror({ windowAnswer: showing() });
  assert.deepEqual(await two.subject.control({ action: 'show' }), { showing: ['a', 'b'] });
  await two.subject.control({ action: 'capture' });
  assert.deepEqual(two.asked, [{ action: 'show', device: 'a' }, { action: 'show', device: 'b' }, { action: 'capture' }]);
  const three = mirror({ phones: [android('a'), android('b'), android('c')], windowAnswer: showing() });
  await assert.rejects(three.subject.control({ action: 'show' }), code('MIRROR_CHOICE_NEEDED'));
  assert.deepEqual(await three.subject.control({ action: 'show', device: 'Celular c' }), { showing: ['c'] });
  await assert.rejects(mirror({ phones: [] }).subject.control({ action: 'show' }), code('MIRROR_PHONE_NOT_READY'));
});

test('a janela responde o pedido certo, a falha chega com o código e o silêncio vira aviso', async () => {
  const sent = [];
  const tasks = createWindowTasks({ post: task => sent.push(task), answerMs: 20 });
  const good = tasks.ask('mirror', { action: 'capture' }), bad = tasks.ask('mirror', { action: 'show' });
  tasks.done({ id: sent[1].id, ok: false, code: 'MIRROR_LIMIT' });
  tasks.done({ id: sent[0].id, ok: true, result: { file: 'a.png' } });
  assert.deepEqual(await good, { file: 'a.png' });
  await assert.rejects(bad, code('MIRROR_LIMIT'));
  await assert.rejects(tasks.ask('mirror'), code('WINDOW_NOT_ANSWERING'));
  tasks.done({ id: 'desconhecido', ok: true });
});

test('voltar à página com o celular fora espera por ele, em vez de parar', async () => {
  const { subject, state, streams, kinds } = mirror();
  await subject.start('a');
  await until(() => streams.length === 1);
  subject.stop('a');
  state.phones = [];
  await subject.phones();
  await subject.start('a');
  await until(() => kinds('a').includes('lost'));
  state.phones = [android('a')];
  await until(() => streams.length === 2);
  assert.ok(!kinds('a').includes('end'));
  subject.stopAll();
});

test('tirar um celular quando não há nenhum diz isso, e não que falta preparar', async () => {
  await assert.rejects(mirror({ phones: [] }).subject.control({ action: 'hide' }), code('MIRROR_EMPTY'));
});

test('o iPhone aparece pelo cabo sem abrir nada nele e, no Wi-Fi, sozinho, sem texto de espera', async () => {
  const { subject, streams, agents, kinds } = mirror({ phones: [iphone('c', { connection: 'usb' }), iphone('w')] });
  await subject.start('c'); await subject.start('w');
  await until(() => streams.length === 2);
  assert.deepEqual(streams.map(item => item.id).sort(), ['agent', 'cabo:iPhone c']);
  assert.deepEqual(agents.map(agent => agent.id), ['w']);
  assert.ok(!kinds('w').includes('wait'));
  subject.stopAll();
});

test('dois iPhones no Wi-Fi aparecem sozinhos, e o cabo assume quando é ligado; ninguém derruba o primeiro', async () => {
  const { subject, state, streams, agents } = mirror({ phones: [iphone('i'), iphone('j')] });
  await subject.start('i'); await until(() => streams.length === 1);
  await subject.start('j');
  await until(() => streams.length === 2);
  assert.deepEqual(agents.map(agent => agent.id), ['i', 'j']);
  state.phones = [iphone('i'), iphone('j', { connection: 'usb' })];
  await subject.phones();
  await until(() => streams.some(item => item.id === 'cabo:iPhone j'));
  assert.equal(streams[0].stopped, false);
  subject.stopAll();
});

test('tirar o cabo no meio troca para o Wi-Fi sem perder o lugar', async () => {
  const { subject, state, streams, kinds } = mirror({ phones: [iphone('i', { connection: 'usb' })] });
  await subject.start('i'); await until(() => streams.length === 1);
  state.phones = [iphone('i')];
  await subject.phones();
  await until(() => streams.length === 2);
  assert.deepEqual([streams[0].stopped, streams[1].id], [true, 'agent']);
  assert.ok(!kinds('i').includes('end'));
  subject.stopAll();
});

test('iPhone que já tem o automatizador de uma sessão aparece por ele: nada novo abre', async () => {
  const session = { screen: async () => ({ url: 'http://127.0.0.1:9200', width: 390, height: 844 }), stop: async () => assert.fail('o agente da sessão é da sessão') };
  const { subject, streams, agents } = mirror({ phones: [iphone('i')], sessionAgent: () => session });
  await subject.start('i');
  await until(() => streams.some(item => item.id === 'agent'));
  assert.equal(agents.length, 0);
  subject.stopAll();
});

test('com a chave de Agentes desligada, o Espelhamento não abre o automatizador; ligar ou desligar vale na hora', async () => {
  let allowed = false;
  const { subject, streams, agents, posted } = mirror({ phones: [iphone('a'), iphone('b')], automatorAllowed: () => allowed });
  await subject.start('a');
  await until(() => streams.length === 1);
  assert.equal(streams[0].id, 'mirroring'); assert.equal(agents.length, 0);
  await subject.start('b');
  await until(() => posted.some(frame => frame.id === 'b' && /Conecte o cabo/.test(frame.text ?? '')));
  assert.equal(streams.length, 1, 'o app da Apple mostra um só, e nunca com o nome do outro');
  subject.stop('b');
  allowed = true; subject.followSwitch();
  await until(() => streams.at(-1).id === 'agent');
  allowed = false; subject.followSwitch();
  await until(() => streams.at(-1).id === 'mirroring');
  assert.ok(agents.every(agent => agent.stopped));
  subject.stopAll();
});

test('tirar o celular (ou fechar a janela) enquanto ele ainda é procurado não o coloca na tela depois', async () => {
  for (const takeOff of [subject => subject.stop('a'), subject => subject.stopAll()]) {
    const { subject, streams } = mirror();
    const starting = subject.start('a');
    takeOff(subject);
    await starting;
    for (let i = 0; i < 20; i++) await turn();
    assert.equal(subject.has('a'), false);
    assert.equal(streams.length, 0);
    subject.stopAll();
  }
});

test('reconectar pelo Wi-Fi sem o celular voltar à lista tenta uma vez na hora e depois espera', async () => {
  let reached = 0;
  const { subject, state, streams } = mirror({ phones: [android('a', { connection: 'wifi' })], reach: async () => { await turn(); reached++; return true; }, wait: () => new Promise(() => {}) });
  await subject.start('a');
  await until(() => streams.length === 1);
  state.phones = [];
  streams[0].emit({ kind: 'end', reason: 'SCREEN_STREAM_ENDED' });
  // The picture's end waits before looking again: asking for the phones wakes it.
  await turn(); await subject.phones();
  for (let i = 0; i < 30; i++) await turn();
  assert.equal(reached, 2, 'a primeira reconexão é olhada na hora; a segunda já espera');
  subject.stopAll();
});

test('o celular tirado da tela enquanto era procurado não recebe mais nada', async () => {
  const { subject, state, streams, kinds } = mirror();
  await subject.start('a');
  await until(() => streams.length === 1);
  let found;
  const looks = state.looks;
  Object.defineProperty(state, 'phones', { get: () => new Promise(resolve => { found = resolve; }) });
  streams[0].emit({ kind: 'end', reason: 'DEVICE_STREAM_ENDED' });
  await until(() => state.looks > looks && found);
  subject.stop('a');
  const before = kinds('a').length;
  found([]);
  for (let i = 0; i < 10; i++) await turn();
  assert.equal(kinds('a').length, before);
});
