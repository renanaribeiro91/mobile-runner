import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createDeviceControl } from '../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { createKnownPaths } from '../../../../../src/contexts/devices/application/known-screens/known-paths.mjs';
import { assignRefs, createRefTable } from '../../../../../src/contexts/devices/domain/screen/tree/nodes/refs.mjs';
import { closerOf, withNotice } from '../../../../../src/contexts/devices/domain/known-screens/known-notices.mjs';
import { pathFrom, pathNamed } from '../../../../../src/contexts/devices/domain/known-screens/known-screens.mjs';
import { createKnownScreensStore } from '../../../../../src/contexts/devices/infrastructure/control/known-screens-store.mjs';
import { dataDir } from '../../../../../src/shared/files/paths/paths.mjs';

const rect = (x, y, w = 100, h = 40) => ({ x, y, w, h });
let count = 0;
const withRefs = nodes => assignRefs(createRefTable(), nodes);
const node = (role, name, extra = {}) => ({ key: `${role}-${name}`, role, name, rect: rect(0, 60 + ++count % 10 * 50), source: 'native', actions: role === 'button' ? ['tap'] : role === 'textbox' ? ['tap', 'type'] : [], ...extra });
const EMPTY = { paths: [], notices: [] };
const refusal = (code, reason) => error => error.code === code && reason.test(error.details.reason);

function memory(known = EMPTY) {
  return { known: () => known, read: async () => known, update: async (_project, change) => { known = change(known); return known; } };
}
/** An app of pages: a touch goes to the page named like the button, unless `over` (a notice) is open. */
function app(pages, { start = 'Início', notices, over } = {}) {
  const state = { page: start, clock: 10000, taps: [], over, log: [] };
  const native = {
    observe: async () => ({ screen: { w: 400, h: 800 }, nodes: [node('heading', state.page), ...pages[state.page].map(name => node('button', name)), ...(state.over ? [node('dialog', state.over.title, { children: [node('text', state.over.title), ...state.over.buttons.map(name => node('button', name))] })] : [])] }),
    tap: async entry => { state.taps.push(entry.name); if (state.over?.buttons.includes(entry.name)) state.over = undefined; else if (pages[entry.name]) state.page = entry.name; },
    type: async () => {},
  };
  const control = createDeviceControl({ native, platform: 'android', notices, log: async event => { state.log.push(event); }, now: () => state.clock, sleep: async ms => { state.clock += ms; } });
  return { state, control };
}
const LOJA = { Início: ['Menu', 'Ajuda'], Menu: ['Favoritos', 'Conta'], Favoritos: ['Ordenar'], Conta: [], Ajuda: [] };
const STEPS = [{ action: 'tap', target: 'Menu', expect: 'Favoritos' }, { action: 'tap', target: 'Favoritos' }];

test('o caminho que deu certo é salvo pelos nomes e refeito do começo, do meio e quando já chegou', async () => {
  const store = memory(), paths = createKnownPaths({ store, now: () => 0 });
  const first = await paths.learn('loja', app(LOJA).control, STEPS, 'Meus favoritos');
  assert.deepEqual(first.caminho, { nome: 'Meus favoritos', salvo: true });
  assert.deepEqual(store.known().paths, [{ name: 'Meus favoritos', from: 'Início', savedAt: '1970-01-01T00:00:00.000Z', steps: [STEPS[0], { ...STEPS[1], expect: 'Favoritos' }] }]);
  const again = app(LOJA), whole = await paths.goTo('loja', again.control, 'favoritos');
  assert.deepEqual([whole.ok, again.state.taps], [true, ['Menu', 'Favoritos']]);
  const middle = app(LOJA, { start: 'Menu' }), rest = await paths.goTo('loja', middle.control, 'Meus Favoritos');
  assert.deepEqual([rest.ok, rest.caminho.pulados, middle.state.taps], [true, 1, ['Favoritos']]);
  const there = app(LOJA, { start: 'Favoritos' });
  assert.equal((await paths.goTo('loja', there.control, 'Meus favoritos')).caminho.chegou, true);
  assert.deepEqual(there.state.taps, []);
});

test('app mudado marca o caminho; tela fora do caminho não marca; quando volta a dar certo a marca sai', async () => {
  const store = memory(), paths = createKnownPaths({ store });
  await paths.learn('loja', app(LOJA).control, STEPS, 'Favoritos');
  const changed = await paths.goTo('loja', app({ ...LOJA, Menu: ['Lista de desejos'] }).control, 'Favoritos');
  assert.deepEqual([changed.ok, changed.caminho.mudou, store.known().paths[0].changed], [false, true, true]);
  assert.equal((await paths.goTo('loja', app(LOJA).control, 'Favoritos')).ok, true);
  assert.equal(store.known().paths[0].changed, false);
  const away = await paths.goTo('loja', app(LOJA, { start: 'Ajuda' }).control, 'Favoritos');
  assert.deepEqual([away.ok, away.caminho.fora, store.known().paths[0].changed], [false, 'Início', false]);
  await assert.rejects(paths.goTo('loja', app(LOJA).control, 'Pedidos'), refusal('PATH_UNKNOWN', /"Favoritos"/));
});

test('caminho com texto digitado, dado pessoal, ponto na tela ou botão que grava não é salvo, e o motivo é dito', async () => {
  const save = (steps, name = 'Conta') => () => pathFrom({ name, steps, to: 'Conta', savedAt: '' });
  assert.throws(save([{ action: 'type', target: 'CPF', text: '123' }]), refusal('PATH_NOT_SAVED', /^O passo 1 digita/));
  assert.throws(save([{ action: 'tap', target: 'Pedido 123.456' }]), refusal('PATH_NOT_SAVED', /dado pessoal/));
  assert.throws(save([{ action: 'tap', target: 'Olá, Ana' }]), refusal('PATH_NOT_SAVED', /dado pessoal/));
  assert.throws(save([{ action: 'tap', at: { x: 1, y: 2 } }]), refusal('PATH_NOT_SAVED', /nome do elemento/));
  assert.throws(save([{ action: 'press', key: 'enter' }]), refusal('PATH_NOT_SAVED', /não é um toque/));
  for (const target of ['Excluir conta', 'Pagar', 'Finalizar compra', 'Salvar', 'Aceito os termos', 'Sim', 'Cancelar pedido']) assert.throws(save([{ action: 'tap', target }]), refusal('PATH_NOT_SAVED', /grava, apaga/), target);
  for (const target of ['Pagamentos', 'Minhas compras', 'Transferências', '2ª via', 'Cancelar']) assert.doesNotThrow(save([{ action: 'tap', target }]), target);
  assert.throws(() => pathFrom({ name: 'Conta', steps: [{ action: 'tap', target: 'Conta' }], savedAt: '' }), refusal('PATH_NOT_SAVED', /expect/));
  const done = await createKnownPaths({ store: memory() }).learn('loja', app(LOJA).control, [{ action: 'tap', target: 'Menu' }, { action: 'type', target: 'Favoritos', text: 'segredo' }], 'X1');
  assert.equal(done.caminho.salvo, false);
  assert.equal(JSON.stringify(done.caminho).includes('segredo'), false);
});

const NOTICE = { id: 'n1', see: 'Novidades', tap: 'Agora não', on: true };
const popup = { title: 'Novidades da versão', buttons: ['Agora não', 'Ver'] };

test('aviso ligado é fechado antes do toque e durante a espera, uma vez, e contado na resposta e na atividade', async () => {
  const { state, control } = app(LOJA, { over: popup, notices: async () => [NOTICE] });
  const done = await control.send('tap', { target: 'Menu' });
  assert.deepEqual([done.ok, done.avisos, state.taps], [true, ['Novidades'], ['Agora não', 'Menu']]);
  assert.match(state.log[0].message, /Fechou o aviso conhecido "Novidades"/);
  state.over = popup;
  const waited = await control.wait({ for: { text: 'Carrinho' }, timeoutMs: 1000 });
  assert.deepEqual([waited.ok, waited.avisos, state.over], [false, ['Novidades'], undefined]);
});

test('o aviso fica como está para a pessoa, quando é o alvo do pedido, quando está desligado e quando oferece gravar algo', async () => {
  const person = app(LOJA, { over: popup, notices: async () => [NOTICE] });
  await person.control.send('tap', { target: 'Menu' }, { by: 'person' });
  assert.deepEqual(person.state.taps, ['Menu']);
  const asked = app(LOJA, { over: popup, notices: async () => [NOTICE] });
  assert.equal((await asked.control.wait({ for: { text: 'Novidades' } })).ok, true);
  await asked.control.send('tap', { target: 'Agora não' });
  assert.deepEqual(asked.state.taps, ['Agora não']);
  const off = app(LOJA, { over: popup, notices: async () => [] });
  await off.control.send('tap', { target: 'Menu' });
  assert.deepEqual(off.state.taps, ['Menu']);
  const risky = [node('dialog', 'Novidades', { children: [node('button', 'Agora não'), node('button', 'Confirmar compra')] })];
  assert.equal(closerOf(withRefs(risky), NOTICE), undefined);
  assert.equal(closerOf(withRefs([node('button', 'Salvar'), node('dialog', 'Novidades', { children: [node('button', 'Agora não')] })]), NOTICE)?.name, 'Agora não', 'o que está fora do aviso não conta');
});

test('aviso nasce desligado e o que grava, compra ou aceita é recusado', () => {
  const known = withNotice(EMPTY, { id: 'a', see: ' Novidades ', tap: 'Entendi' });
  assert.deepEqual(known.notices, [{ id: 'a', see: 'Novidades', tap: 'Entendi', on: false }]);
  assert.throws(() => withNotice(known, { id: 'b', see: 'novidades', tap: 'OK' }), refusal('NOTICE_REFUSED', /já está/));
  for (const tap of ['Confirmar', 'Aceitar', 'Sim', 'Excluir', 'Permitir']) assert.throws(() => withNotice(EMPTY, { id: 'c', see: 'Aviso', tap }), refusal('NOTICE_REFUSED', /grava/), tap);
  assert.equal(pathNamed({ paths: [{ name: 'Conta' }, { name: 'Contatos' }] }, 'cont'), undefined, 'dois nomes parecidos não são adivinhados');
});

test('o arquivo fica na pasta do projeto no Runner, aguenta mudanças ao mesmo tempo e um arquivo danificado não impede o uso', async () => {
  await mkdir(dataDir, { recursive: true });
  const store = createKnownScreensStore(dataDir);
  await Promise.all(['Um', 'Dois', 'Três'].map((see, index) => store.update('loja', known => withNotice(known, { id: `n${index}`, see: `Aviso ${see}`, tap: 'OK' }))));
  const file = path.join(dataDir, 'projects/loja/known-screens.json');
  assert.equal(JSON.parse(await readFile(file, 'utf8')).notices.length, 3);
  assert.equal((await createKnownScreensStore(dataDir).read('loja')).notices.length, 3);
  await writeFile(file, '{ "paths": [');
  assert.deepEqual(await createKnownScreensStore(dataDir).read('loja'), EMPTY);
  assert.deepEqual(await readdir(path.dirname(file)), ['known-screens.json.danificado']);
});
