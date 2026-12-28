import test from 'node:test';
import assert from 'node:assert/strict';
import { namedNodes } from '../../../../../../src/contexts/devices/domain/screen/tree/sources/named-nodes.mjs';
import { nameFromInside } from '../../../../../../src/contexts/devices/domain/screen/facts/screen-facts.mjs';
import { createDeviceControl } from '../../../../../../src/contexts/devices/application/session/control/device-control.mjs';
import { flowCheck } from '../../../../../../src/contexts/devices/application/session/flow/flow-check.mjs';
import { runFlow } from '../../../../../../src/contexts/devices/application/session/flow/device-flow.mjs';
import { flatten } from '../../../../../../src/contexts/devices/domain/screen/tree/nodes/nodes.mjs';
import { pruneTree } from '../../../../../../src/contexts/devices/domain/screen/tree/pruning/prune.mjs';
import { parseWdaSource } from '../../../../../../src/contexts/devices/domain/screen/tree/sources/wda-tree.mjs';

const rect = (x, y, w = 100, h = 40) => ({ x, y, w, h });
const node = (key, role, name, at, extra = {}) => ({ key, role, name, rect: at, source: 'native', actions: role === 'button' ? ['tap'] : [], ...extra });
const field = (key, name, at) => node(key, 'textbox', name, at, { actions: ['tap', 'type'] });

/** An app with pages: a touch on a button goes to the page of its name. Each reading costs `cost` on a clock only the test moves. */
function app(pages, { cost = 0, start = 'login' } = {}) {
  const state = { page: start, clock: 10000, reads: 0, calls: [] };
  const native = {
    observe: async () => { state.reads++; state.clock += cost; return { screen: { w: 400, h: 800 }, nodes: pages[state.page]() }; },
    tap: async (entry, args) => { state.calls.push(['tap', entry?.key ?? args.at]); if (pages[entry?.name]) state.page = entry.name; },
    type: async (entry, args) => { state.calls.push(['type', entry?.key, args.text]); },
    press: async () => { state.calls.push(['press']); },
  };
  const control = createDeviceControl({ native, platform: 'ios', now: () => state.clock, sleep: async ms => { state.clock += ms; } });
  return { state, control, flow: steps => runFlow(control, steps, { now: () => state.clock }) };
}
const loja = {
  login: () => [node('h', 'heading', 'Acesso', rect(0, 60)), field('cpf', 'CPF', rect(0, 120)), node('go', 'button', 'Entrar', rect(0, 200))],
  Entrar: () => [node('h2', 'heading', 'Início', rect(0, 60)), node('p', 'button', 'Pedidos', rect(0, 120)), node('t', 'text', '10:42', rect(300, 60))],
  Pedidos: () => [node('h3', 'heading', 'Pedidos', rect(0, 60)), node('d', 'dialog', 'Aviso', rect(0, 200, 300, 200), { children: [node('ok', 'button', 'Entendi', rect(20, 300))] })],
};

test('o lote faz os passos em ordem e devolve cada um com o tempo e a tela final', async () => {
  const { flow, state } = app(loja, { cost: 100 });
  const done = await flow([{ action: 'type', target: 'CPF', text: '123' }, { action: 'tap', target: 'Entrar', expect: 'Início' }, { wait: { text: 'Pedidos' } }, { action: 'tap', target: 'Pedidos' }]);
  assert.equal(done.ok, true);
  assert.deepEqual(state.calls, [['type', 'cpf', '123'], ['tap', 'go'], ['tap', 'p']]);
  assert.deepEqual(done.passos.map(step => step.ok), [true, true, true, true]);
  assert.equal(done.passos[1].esperado, true);
  assert.ok(done.passos.every(step => step.ms > 0));
  assert.equal(done.passos[3].dialogo, 'Aviso');
  assert.match(done.tela, /button "Entendi"/);
  assert.ok(!JSON.stringify(done.passos).includes('123'), 'o que foi digitado nunca volta no relato');
});

test('o lote para no primeiro passo que não deu certo, diz por quê e não faz os seguintes', async () => {
  const { flow, state } = app(loja, { cost: 100 });
  const missing = await flow([{ action: 'tap', target: 'Sair' }, { action: 'tap', target: 'Entrar' }]);
  assert.deepEqual([missing.ok, missing.parou.passo, missing.parou.motivo, missing.faltaram], [false, 1, 'NOT_FOUND', 1]);
  assert.deepEqual(state.calls, []);
  const other = await flow([{ action: 'tap', target: 'Entrar', expect: 'Carrinho', timeoutMs: 500 }, { action: 'tap', target: 'Pedidos' }]);
  assert.deepEqual([other.parou.passo, other.parou.motivo], [1, 'EXPECT_NOT_MET']);
  assert.match(other.tela, /heading "Início"/);
  const broken = await runFlow({ send: async () => { throw Object.assign(new Error(), { code: 'TARGET_COVERED' }); }, wait: async () => ({ ok: true }), observe: async () => { throw new Error(); } }, [{ action: 'tap', target: 'x' }]);
  assert.deepEqual([broken.parou.motivo, broken.tela], ['TARGET_COVERED', '']);
});

test('o lote tem um tempo máximo: o que não coube é dito, nunca segue em silêncio', async () => {
  let clock = 0;
  const slow = { send: async () => { clock += 60; return { ok: true, resumo: 'feito' }; }, wait: async () => ({ ok: true }), observe: async () => ({ text: 'fim' }) };
  const done = await runFlow(slow, Array.from({ length: 5 }, () => ({ action: 'press', key: 'enter' })), { now: () => clock, budgetMs: 100 });
  assert.deepEqual([done.ok, done.parou, done.faltaram], [false, { passo: 3, motivo: 'FLOW_TIME_OVER' }, 3]);
});

test('outro final que não o primeiro de any para o lote e é dito, em vez de "deu certo"', async () => {
  const { flow, state } = app(loja, { cost: 100 });
  const done = await flow([{ action: 'tap', target: 'Entrar' }, { wait: { any: [{ text: 'Carrinho' }, { text: 'Pedidos' }] } }, { action: 'tap', target: 'Pedidos' }]);
  assert.deepEqual([done.ok, done.parou, done.faltaram], [false, { passo: 2, motivo: 'OTHER_ENDING', apareceu: 'Pedidos' }, 1]);
  assert.deepEqual(state.calls, [['tap', 'go']]);
  assert.equal((await flow([{ wait: { any: [{ text: 'Pedidos' }, { text: 'Carrinho' }] } }])).ok, true);
});

test('um diálogo que pede resposta encerra a espera cedo; um que só carrega, não', async () => {
  const { control, state } = app(loja, { start: 'Pedidos', cost: 100 });
  const began = state.clock, stuck = await control.wait({ for: { text: 'Pago' }, timeoutMs: 40000 });
  assert.deepEqual([stuck.ok, stuck.motivo, stuck.dialogo], [false, 'DIALOG_OPEN', 'Aviso']);
  assert.ok(state.clock - began < 8000);
  const busy = app({ login: () => [node('d', 'dialog', 'Processando', rect(0, 0), { children: [node('t', 'text', 'Aguarde', rect(0, 0))] })] }, { cost: 100 });
  assert.equal((await busy.control.wait({ for: { text: 'Pago' }, timeoutMs: 20000 })).motivo, 'TIMEOUT');
});

test('a conferência diz o esperado e o obtido em palavras, e só o que o app fez reprova', async () => {
  const { flow } = app(loja, { cost: 100 });
  const failed = await flow([{ action: 'tap', target: 'Entrar', expect: 'Início' }, { wait: { any: [{ text: 'Carrinho' }, { text: 'Pedidos' }] } }]);
  assert.deepEqual(flowCheck(failed, { failedRequests: 1 }), { ok: false, expected: 'Início · Carrinho', got: 'Passo 2: apareceu "Pedidos"; 1 chamada falhou' });
  assert.deepEqual(flowCheck(await flow([{ wait: { text: 'Pedidos' } }])), { ok: true, expected: 'Pedidos', got: 'Igual ao esperado' });
  assert.equal(flowCheck(await flow([{ wait: { text: 'Carrinho' }, timeoutMs: 300 }])).got, 'Passo 1: não apareceu "Carrinho"');
  assert.equal(flowCheck(await flow([{ wait: { idle: true } }])).ok, undefined, 'nada a conferir não é aprovado');
  assert.equal(flowCheck({ ok: false, esperava: ['Início'], passos: [], parou: { passo: 2, motivo: 'FLOW_TIME_OVER' } }).ok, undefined, 'o tempo do lote não reprova o app');
});

test('alternativas com o mesmo texto e papéis diferentes não se confundem', async () => {
  const pages = { login: () => [node('a', 'alert', 'Reembolso', rect(0, 60))] };
  assert.equal((await app(pages).flow([{ wait: { any: [{ text: 'Reembolso', role: 'heading' }, { text: 'Reembolso', role: 'alert' }] } }])).parou.motivo, 'OTHER_ENDING');
});

test('a ação diz o que entrou, o que saiu e o título, sem contar o relógio como mudança', async () => {
  const { control, state } = app(loja, { cost: 100 });
  const done = await control.send('tap', { target: 'Entrar' });
  assert.deepEqual([done.mudou, done.titulo, done.entrou, done.saiu], [true, 'Início', ['Início', 'Pedidos'], ['Acesso', 'CPF', 'Entrar']]);
  let minute = 42;
  loja.relogio = () => [node('r', 'text', `10:${minute++}`, rect(0, 100)), node('b', 'button', 'Fixo', rect(0, 200))];
  state.page = 'relogio';
  assert.equal((await control.send('tap', { target: 'Fixo' })).mudou, false);
  delete loja.relogio;
});

test('uma mudança que demora a aparecer não vira "não mudou"', async () => {
  let reads = 0;
  const native = { observe: async () => { reads++; return { screen: { w: 400, h: 800 }, nodes: reads < 3 ? loja.login() : loja.Entrar() }; }, tap: async () => {} };
  const done = await createDeviceControl({ native, sleep: async () => {} }).send('tap', { target: 'Entrar' });
  assert.deepEqual([done.mudou, done.titulo], [true, 'Início']);
});

test('no aparelho lento a leitura que o agente acabou de fazer serve de antes do toque; velha ou no meio de uma ação, não', async () => {
  const { control, state } = app(loja, { cost: 3000 });
  const ref = text => text.match(/\[(e\d+)\] button "Entrar"/)[1];
  const seen = ref((await control.observe()).text);
  state.reads = 0;
  await control.send('tap', { ref: seen });
  assert.equal(state.reads, 1, 'só a leitura depois do toque');
  state.page = 'login';
  const again = ref((await control.observe()).text);
  state.clock += 5000; state.reads = 0;
  await control.send('tap', { ref: again });
  assert.equal(state.reads, 2, 'a leitura velha não vale');
});

test('a espera pelo que apareceu usa a leitura que o toque acabou de fazer; sumir e ficar parada leem de novo', async () => {
  const { control, state } = app(loja, { cost: 3000 });
  await control.send('tap', { target: 'Entrar' });
  state.reads = 0;
  assert.equal((await control.wait({ for: { text: 'Pedidos' } })).ok, true);
  assert.equal(state.reads, 0);
  assert.equal((await control.wait({ for: { text: 'CPF', gone: true } })).ok, true);
  assert.equal(state.reads, 1);
});

test('esperar uma de várias coisas diz qual veio; sem nenhuma, devolve título, diálogo, o nome mais parecido e a tela', async () => {
  const { control, state } = app(loja);
  assert.deepEqual(await control.wait({ for: { any: [{ text: 'Senha inválida' }, { text: 'entrar' }] } }), { ok: true, achado: 'button "Entrar"', qual: 'entrar', indice: 1 });
  state.page = 'Pedidos';
  const none = await control.wait({ for: { text: 'Pedidos recentes' }, timeoutMs: 1000 });
  assert.deepEqual([none.motivo, none.titulo, none.dialogo], ['TIMEOUT', 'Pedidos', 'Aviso']);
  assert.match(none.parecido, /^\[e\d+\] heading "Pedidos"$/);
  assert.throws(() => control.wait({ for: { any: [{}] } }), { code: 'ARGUMENT_INVALID' });
});

test('a tela que nunca para diz o que está mexendo', async () => {
  let turn = 0;
  const native = { observe: async () => ({ screen: { w: 400, h: 800 }, nodes: [node('b', 'text', `Oferta ${turn++}`, rect(0, 100))] }) };
  let clock = 0;
  const done = await createDeviceControl({ native, now: () => clock, sleep: async ms => { clock += ms; } }).wait({ for: { idle: true }, timeoutMs: 1500 });
  assert.equal(done.motivo, 'TIMEOUT');
  assert.equal(done.mexendo.length, 2);
  assert.match(done.mexendo[0], /^Oferta \d$/);
});

test('entre elementos iguais, near escolhe o vizinho do nome dado e inside só olha dentro dele', async () => {
  const cards = () => ['Casa', 'Trabalho'].map((name, index) => node(`c${index}`, 'listitem', undefined, rect(0, index * 300, 400, 200), { children: [node(`t${index}`, 'text', name, rect(10, index * 300 + 10)), node(`e${index}`, 'button', 'Editar', rect(10, index * 300 + 80))] }));
  const { control, state } = app({ login: cards });
  assert.equal((await control.send('tap', { target: 'Editar' })).ask, 'AMBIGUOUS');
  await control.send('tap', { target: 'Editar', near: 'Trabalho' });
  await control.send('tap', { target: 'Editar', near: 'Casa' });
  assert.deepEqual(state.calls.map(call => call[1]), ['e1', 'e0']);
  assert.equal((await control.send('tap', { target: 'Editar', inside: 'Escola' })).ask, 'NOT_FOUND');
  const boxed = app({ login: () => [node('g', 'form', 'Entrega', rect(0, 0, 400, 200), { children: [node('x', 'button', 'Salvar', rect(0, 20))] }), node('y', 'button', 'Salvar', rect(0, 400))] });
  await boxed.control.send('tap', { target: 'Salvar', inside: 'Entrega' });
  assert.deepEqual(boxed.state.calls, [['tap', 'x']]);
});

test('o toque num ponto diz o que havia nele', async () => {
  const { control } = app(loja);
  assert.equal((await control.send('tap', { at: { x: 50, y: 220 } })).noPonto, 'button "Entrar"');
  assert.equal((await control.send('tap', { at: { x: 390, y: 790 } })).noPonto, undefined);
});

test('no iPhone, o que se toca sem nome leva o dos textos de dentro, e as barras de rolagem não entram', () => {
  const at = (x, y, width, height) => ({ x, y, width, height });
  const { nodes } = parseWdaSource({ rect: at(0, 0, 400, 800), children: [{ type: 'Other', traits: 'Button', rect: at(0, 100, 400, 80), children: [{ type: 'StaticText', label: 'Boleto', rect: at(10, 110, 80, 20) }] },
    { type: 'Other', label: 'Vertical scroll bar, 2 pages', value: '0%', rect: at(390, 0, 10, 800) }] }, { scale: 1 });
  assert.equal(nodes.length, 1);
  assert.deepEqual(nodes[0].actions, ['tap']);
});

test('com maxNodes pedido, os itens parecidos vêm todos', () => {
  const rows = [node('l', 'list', 'Pedidos', rect(0, 0, 400, 800), { children: Array.from({ length: 40 }, (_, index) => node(`r${index}`, 'button', `Pedido ${index}`, rect(0, index * 20))) })];
  assert.ok(flatten(pruneTree(rows).nodes).length < 30);
  assert.equal(flatten(pruneTree(rows, { maxNodes: 300, similar: false }).nodes).length, 41);
});

test('botão dentro de um elemento tocável sem nome não dá dois elementos com o mesmo nome; cartão toma só o que é dele', () => {
  const rect = { x: 0, y: 0, w: 100, h: 40 }, actions = ['tap'];
  const [host] = nameFromInside([{ ref: 'e1', role: 'generic', rect, actions, children: [{ ref: 'e2', role: 'button', name: 'Continuar', rect, actions, children: [] }] }]);
  assert.equal(host.name, undefined);
  assert.equal(namedNodes([host], 'Continuar').length, 1);
  const [card] = nameFromInside([{ role: 'generic', rect, actions, children: [{ role: 'text', name: 'Pedido 42', rect, children: [] }, { role: 'button', name: 'Repetir', rect, actions, children: [] }] }]);
  assert.equal(card.name, 'Pedido 42');
});
