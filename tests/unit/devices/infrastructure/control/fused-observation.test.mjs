import test from 'node:test';
import assert from 'node:assert/strict';
import { createFusedObserver } from '../../../../../src/contexts/devices/infrastructure/control/fused-observation.mjs';
import { flatten } from '../../../../../src/contexts/devices/domain/screen/tree/nodes/nodes.mjs';

const screen = { w: 400, h: 800, scale: 2, orientation: 'portrait' };
const native = () => ({ screen, nodes: [{ role: 'window', rect: { x: 0, y: 0, w: 400, h: 800 }, children: [
  { role: 'webview', rect: { x: 0, y: 100, w: 400, h: 700 }, children: [] },
  { role: 'button', name: 'Voltar', rect: { x: 0, y: 0, w: 80, h: 100 }, children: [] }] }] });
const page = (extra = {}) => ({ screen, url: 'http://app/', focus: true, editing: false, nodes: [{ role: 'button', name: 'Entrar', rect: { x: 10, y: 20, w: 100, h: 40 }, children: [] }], ...extra });

function setup(deps = {}) {
  const calls = { native: 0 };
  let next = page();
  const observe = createFusedObserver({ readNative: async () => { calls.native++; return native(); }, web: { observe: async () => next }, unavailable: reason => new Error(reason), ...deps });
  return { observe, calls, set: value => { next = value; } };
}

const entrar = seen => flatten(seen.nodes).find(node => node.name === 'Entrar');

test('a página calma reaproveita a moldura nativa e o lugar medido: a árvore nativa é lida uma vez só', async () => {
  const { observe, calls } = setup();
  const first = await observe({ scope: 'viewport' });
  const second = await observe({ scope: 'viewport' });
  assert.equal(calls.native, 1);
  assert.deepEqual(entrar(second).rect, entrar(first).rect);
  assert.deepEqual(entrar(second).rect, { x: 10, y: 120, w: 100, h: 40 });
  assert.ok(flatten(second.nodes).some(node => node.name === 'Voltar'));
});

test('app que é só a página: trocar de tela dentro dele não relê o nativo; se a página mudou de altura, relê', async () => {
  const bare = () => ({ screen, nodes: [{ role: 'window', name: 'Loja', rect: { x: 0, y: 0, w: 400, h: 800 }, children: [{ role: 'webview', name: 'Loja', rect: { x: 0, y: 0, w: 400, h: 800 }, children: [] }] }] });
  for (const [height, expected] of [[800, 1], [700, 2]]) {
    let reads = 0, next = page();
    const observe = createFusedObserver({ readNative: async () => { reads++; return bare(); }, web: { observe: async () => next }, unavailable: reason => new Error(reason) });
    await observe({ scope: 'viewport' });
    next = page({ url: 'http://app/pedidos', screen: { ...screen, h: height } });
    await observe({ scope: 'viewport' });
    assert.equal(reads, expected);
  }
});

test('trocar de tela com o teclado ainda fechando não relê o nativo: a altura já foi vista com ele aberto', async () => {
  let reads = 0, next = page(), keyboard;
  const observe = createFusedObserver({ readNative: async () => { reads++; return { screen, nodes: [{ role: 'webview', rect: { x: 0, y: 0, w: 400, h: 800 }, children: [] }] }; },
    web: { observe: async () => next }, extra: async () => keyboard, unavailable: reason => new Error(reason) });
  await observe({ scope: 'viewport' });
  const short = { ...screen, h: 500 };
  keyboard = { role: 'keyboard', rect: { x: 0, y: 500, w: 400, h: 300 }, children: [] };
  next = page({ editing: true, screen: short });
  await observe({ scope: 'viewport' });
  next = page({ url: 'http://app/pedidos', screen: short });
  await observe({ scope: 'viewport' });
  assert.equal(reads, 1);
});

test('onde a leitura nativa é a mesma para o visível e para tudo, pedir o que está fora da tela não a refaz', async () => {
  const { observe, calls } = setup();
  await observe({ scope: 'viewport' });
  await observe({ scope: 'all' });
  await observe({ scope: 'viewport' });
  assert.equal(calls.native, 1);
});

test('campo em foco, página sem foco, outro endereço com barra do próprio app, outra orientação ou pedido do nativo leem o nativo de novo', async () => {
  for (const [change, options] of [[{ editing: true }, {}], [{ focus: false }, {}], [{ url: 'http://app/outra' }, {}], [{ screen: { ...screen, orientation: 'landscape' } }, {}], [{}, { source: ['native', 'web'] }], [{}, { scope: 'all' }]]) {
    const { observe, calls, set } = setup({ scoped: true });
    await observe({ scope: 'viewport' });
    set(page(change));
    await observe({ scope: 'viewport', ...options });
    assert.equal(calls.native, 2, JSON.stringify(change) + JSON.stringify(options));
  }
});

test('a moldura lida com teclado ou diálogo não é guardada: a leitura seguinte, já calma, lê o nativo de novo', async () => {
  const { observe, calls, set } = setup();
  set(page({ editing: true }));
  await observe({ scope: 'viewport' });
  set(page());
  await observe({ scope: 'viewport' });
  await observe({ scope: 'viewport' });
  assert.equal(calls.native, 2);
});

test('teclado que encolhe a página não relê o nativo e entra na leitura; o que empurra a tela relê', async () => {
  const keyboard = { role: 'keyboard', name: 'Teclado', rect: { x: 0, y: 500, w: 400, h: 300 }, children: [] };
  for (const [height, up, readings] of [[500, true, 1], [800, true, 2], [800, false, 1]]) {
    let next = page(), calls = 0;
    const observe = createFusedObserver({ readNative: async () => { calls++; return native(); }, web: { observe: async () => next }, extra: async () => next.editing && up ? keyboard : undefined, unavailable: reason => new Error(reason) });
    const first = await observe({ scope: 'viewport' });
    next = page({ editing: true, screen: { ...screen, h: height } });
    const seen = await observe({ scope: 'viewport' });
    assert.equal(calls, readings, `altura ${height}, teclado ${up}`);
    assert.equal(flatten(seen.nodes).filter(node => node.role === 'keyboard').length, up ? 1 : 0);
    if (readings === 1) assert.deepEqual(entrar(seen).rect, entrar(first).rect);
  }
});

test('página ilegível: lê o nativo e diz o porquê; sem nenhuma das duas, falha com os motivos', async () => {
  const calls = { native: 0 };
  const observe = createFusedObserver({ readNative: async () => { calls.native++; return native(); }, web: { observe: async () => { throw Object.assign(new Error('x'), { details: { reason: 'a página caiu' } }); } }, unavailable: reason => new Error(reason) });
  const seen = await observe({ scope: 'viewport' });
  await observe({ scope: 'viewport' });
  assert.equal(calls.native, 2);
  assert.ok(seen.partial.some(item => item.reason === 'a página caiu'));
  const none = createFusedObserver({ readNative: async () => { throw Object.assign(new Error('x'), { details: { reason: 'sem nativo' } }); }, web: { observe: async () => { throw Object.assign(new Error('x'), { details: { reason: 'sem página' } }); } }, unavailable: reason => new Error(reason) });
  await assert.rejects(none({}), /sem nativo; sem página/);
});

test('tela nativa aberta por cima da página: a página que ficou atrás não entra na leitura, e volta a entrar quando reaparece', async () => {
  let behind = false, reads = 0, next = page();
  const home = { screen, nodes: [{ role: 'heading', name: 'Biometria', rect: { x: 0, y: 0, w: 400, h: 100 }, children: [] }] };
  const observe = createFusedObserver({ readNative: async () => { reads++; return behind ? home : native(); }, web: { observe: async () => next }, unavailable: reason => new Error(reason) });
  assert.ok(entrar(await observe({ scope: 'viewport' })));
  behind = true; next = page({ visible: false });
  const over = await observe({ scope: 'viewport' });
  assert.equal(entrar(over), undefined);
  assert.ok(flatten(over.nodes).some(node => node.name === 'Biometria'));
  behind = false; next = page({ visible: true });
  assert.ok(entrar(await observe({ scope: 'viewport' })));
  assert.equal(reads, 3);
});

test('página que se diz escondida mas aparece na leitura nativa continua sendo lida', async () => {
  const { observe, set } = setup();
  set(page({ visible: false }));
  assert.ok(entrar(await observe({ scope: 'viewport' })));
});
