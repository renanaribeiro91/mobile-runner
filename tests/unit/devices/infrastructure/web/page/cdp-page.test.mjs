import test from 'node:test';
import assert from 'node:assert/strict';
import { createCdpPage } from '../../../../../../src/contexts/devices/infrastructure/web/page/cdp-page.mjs';
import { walkerSource } from '../../../../../../src/contexts/devices/infrastructure/web/walker/page-walker.mjs';

const noSleep = async () => {};

/** A DevTools connection shaped like the real answers: `Runtime.evaluate` hands back an objectId, `callFunctionOn` the walker's value. */
function fakeConnection({ walker = () => ({}), viewport = { w: 400, h: 800, dpr: 2 }, history } = {}) {
  const sent = [];
  let evaluations = 0;
  let failNext = false;
  const connection = {
    sent, failContext: () => { failNext = true; },
    get evaluations() { return evaluations; },
    async command(method, params = {}) {
      sent.push([method, params]);
      if (method === 'Runtime.evaluate' && params.expression === 'globalThis') { evaluations++; return { result: { type: 'object', objectId: `window-${evaluations}` } }; }
      if (method === 'Runtime.evaluate') return { result: { type: 'object', value: params.expression.includes('href') ? 'http://app.test/' : viewport } };
      if (method === 'Runtime.callFunctionOn') {
        if (failNext) { failNext = false; throw new Error('Cannot find context with specified id'); }
        return { result: { type: 'object', value: walker(params.arguments[0].value) } };
      }
      if (method === 'Page.getNavigationHistory') return history;
      if (method === 'Page.navigate') return { frameId: 'F', errorText: params.url.includes('bad') ? 'net::ERR_NAME_NOT_RESOLVED' : undefined };
      if (method === 'Page.captureScreenshot') return { data: 'UE5H' };
      return {};
    },
  };
  return connection;
}
const prepared = { x: 120, y: 340, rect: { x: 100, y: 320, w: 40, h: 40 }, dpr: 2, viewport: { w: 400, h: 800 } };
const mouse = connection => connection.sent.filter(([method]) => method === 'Input.dispatchMouseEvent').map(([, params]) => [params.type, params.x, params.y, params.buttons, params.clickCount]);

test('o leitor vai como texto por Runtime.callFunctionOn, no objeto da janela, e o objectId é reaproveitado', async () => {
  const connection = fakeConnection({ walker: () => ({ screen: { w: 800, h: 1600, scale: 2 }, nodes: [], loading: false }) });
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.observe({ scope: 'all' });
  await page.observe();
  const calls = connection.sent.filter(([method]) => method === 'Runtime.callFunctionOn');
  assert.equal(connection.evaluations, 1);
  assert.equal(calls[0][1].objectId, 'window-1');
  assert.equal(calls[0][1].functionDeclaration, walkerSource);
  assert.deepEqual(calls.map(([, params]) => params.arguments[0].value), [{ op: 'observe', scope: 'all' }, { op: 'observe', scope: 'viewport' }]);
  assert.equal(calls[0][1].returnByValue, true);
});

test('se a página trocou e o objeto da janela morreu, pega outro e repete uma vez', async () => {
  const connection = fakeConnection({ walker: () => ({ screen: { w: 1, h: 1, scale: 1 }, nodes: [] }) });
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.observe();
  connection.failContext();
  await page.observe();
  assert.equal(connection.evaluations, 2);
  connection.failContext();
  const broken = { ...connection, command: async (method, params) => { if (method === 'Runtime.callFunctionOn') throw new Error('sempre'); return connection.command(method, params); } };
  await assert.rejects(createCdpPage({ command: broken.command }).observe(), /sempre/);
});

test('tocar num elemento: prepara, passa o mouse, aperta e solta no centro, em pixels CSS', async () => {
  const connection = fakeConnection({ walker: request => request.op === 'prepare' ? prepared : {} });
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.tap({ key: '7' }, {});
  assert.deepEqual(mouse(connection), [['mouseMoved', 120, 340, 0, 0], ['mousePressed', 120, 340, 1, 1], ['mouseReleased', 120, 340, 0, 1]]);
  assert.deepEqual(connection.sent.find(([method]) => method === 'Runtime.callFunctionOn')[1].arguments[0].value, { op: 'prepare', key: '7' });
});

test('tocar por ponto converte pixels da captura em CSS pela razão da tela', async () => {
  const connection = fakeConnection();
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.tap(undefined, { at: { x: 200, y: 100 } });
  assert.deepEqual(mouse(connection).map(([, x, y]) => [x, y]), [[100, 50], [100, 50], [100, 50]]);
});

test('digitar foca o elemento e insere o texto inteiro, inclusive acentos; limpar seleciona e apaga', async () => {
  const connection = fakeConnection({ walker: request => request.op === 'prepare' ? prepared : { focused: true } });
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.type({ key: '3' }, { text: 'Ação é ótima' });
  const methods = connection.sent.map(([method]) => method);
  assert.deepEqual(methods.filter(method => method !== 'Runtime.evaluate'), ['Runtime.callFunctionOn', 'Runtime.callFunctionOn', 'Input.insertText']);
  assert.deepEqual(connection.sent.at(-1), ['Input.insertText', { text: 'Ação é ótima' }]);
  await assert.rejects(page.type({ key: '3' }, {}), { code: 'ARGUMENT_INVALID' });
  connection.sent.length = 0;
  await page.clear({ key: '3' });
  assert.deepEqual(connection.sent.filter(([method]) => method === 'Runtime.callFunctionOn').map(([, params]) => params.arguments[0].value), [{ op: 'prepare', key: '3' }, { op: 'focus', key: '3', select: true }]);
  assert.deepEqual(connection.sent.filter(([method]) => method === 'Input.dispatchKeyEvent').map(([, params]) => [params.type, params.key]), [['keyDown', 'Backspace'], ['keyUp', 'Backspace']]);
});

test('rolar usa a roda do mouse: direction é o que se quer ver; deslizar move o dedo no sentido oposto', async () => {
  const connection = fakeConnection();
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.scroll(undefined, { direction: 'down', amount: 0.5 });
  const wheel = connection.sent.find(([, params]) => params.type === 'mouseWheel')[1];
  assert.deepEqual([wheel.x, wheel.y, wheel.deltaX, wheel.deltaY], [200, 400, 0, 400]);
  await page.scroll(undefined, { direction: 'left', amount: 0.25 });
  assert.deepEqual(connection.sent.filter(([, params]) => params.type === 'mouseWheel').map(([, params]) => [params.deltaX, params.deltaY]), [[0, 400], [-100, 0]]);
  connection.sent.length = 0;
  await page.swipe(undefined, { direction: 'up', amount: 0.5 });
  const moves = mouse(connection);
  assert.deepEqual(moves[1].slice(0, 4), ['mousePressed', 200, 400, 1]);
  assert.deepEqual(moves.at(-1).slice(0, 3), ['mouseReleased', 200, 0]);
  assert.equal(moves.length, 2 + 8 + 1);
});

test('segurar espera a duração e arrastar vai de um ponto ao outro', async () => {
  const waits = [];
  const connection = fakeConnection({ walker: request => request.op === 'prepare' ? (request.key === 'a' ? prepared : { ...prepared, x: 300, y: 500 }) : {} });
  const page = createCdpPage({ command: connection.command, sleep: async ms => { waits.push(ms); } });
  await page.long_press({ key: 'a' }, { durationMs: 900 });
  assert.ok(waits.includes(900));
  connection.sent.length = 0;
  await page.drag({ key: 'a' }, { toEntry: { key: 'b' } });
  const moves = mouse(connection);
  assert.deepEqual([moves[1].slice(1, 3), moves.at(-1).slice(1, 3)], [[120, 340], [300, 500]]);
  await assert.rejects(page.drag({ key: 'a' }, {}), { code: 'ARGUMENT_INVALID' });
});

test('o que a leitura da página recusa vira o erro certo: elemento sumido, coberto ou desativado', async () => {
  let answer = { error: 'STALE' };
  const page = createCdpPage({ command: fakeConnection({ walker: () => answer }).command, sleep: noSleep });
  await assert.rejects(page.tap({ key: '1' }, {}), { code: 'STALE_REF' });
  answer = { error: 'COVERED' };
  await assert.rejects(page.tap({ key: '1' }, {}), error => error.code === 'ELEMENT_NOT_ACTIONABLE' && error.details.reason === 'outro elemento está por cima dele');
  answer = { error: 'DISABLED' };
  await assert.rejects(page.tap({ key: '1' }, {}), error => error.code === 'ELEMENT_NOT_ACTIONABLE' && error.details.reason === 'o elemento está desativado');
});

test('teclas, histórico e endereço: início não existe no navegador, só http e https navegam', async () => {
  const connection = fakeConnection({ history: { currentIndex: 1, entries: [{ id: 10 }, { id: 11 }] } });
  const page = createCdpPage({ command: connection.command, sleep: noSleep });
  await page.press(undefined, { key: 'enter' });
  assert.deepEqual(connection.sent.filter(([method]) => method === 'Input.dispatchKeyEvent').map(([, params]) => [params.type, params.key, params.text]), [['keyDown', 'Enter', '\r'], ['keyUp', 'Enter', undefined]]);
  await page.press(undefined, { key: 'back' });
  assert.deepEqual(connection.sent.at(-1), ['Page.navigateToHistoryEntry', { entryId: 10 }]);
  await assert.rejects(page.press(undefined, { key: 'forward' }), error => error.code === 'OPERATION_UNSUPPORTED' && /seguinte/.test(error.details.reason));
  await assert.rejects(page.press(undefined, { key: 'home' }), { code: 'OPERATION_UNSUPPORTED' });
  await page.navigate(undefined, { url: 'https://app.test/a?b=1' });
  assert.deepEqual(connection.sent.at(-1), ['Page.navigate', { url: 'https://app.test/a?b=1' }]);
  await assert.rejects(page.navigate(undefined, { url: 'javascript:alert(1)' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(page.navigate(undefined, { url: 'file:///etc/passwd' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(page.navigate(undefined, { url: 'http://bad.test/' }), { code: 'WEB_COMMAND_FAILED' });
  assert.equal(await page.screenshot(), 'UE5H');
  assert.equal(await page.url(), 'http://app.test/');
});

test('Início e apps recentes aparecem como limite de press nas capacidades', () => {
  assert.match(createCdpPage({ command: async () => ({}) }).degraded.press, /Início e apps recentes/);
});

test('dedo ao vivo: página de toque recebe eventos de toque; página de mouse recebe mouse; em pixels de captura; sem `live` a página não segue o dedo', async () => {
  assert.equal(createCdpPage({ command: async () => ({}) }).touch, undefined);
  const run = async ({ touch }) => {
    const connection = fakeConnection({ viewport: { dpr: 2, touch } });
    const page = createCdpPage({ command: connection.command, sleep: noSleep, live: true });
    await page.touch('down', 200, 400);
    await page.touch('move', 220, 440);
    await page.touch('up', 220, 440);
    return connection.sent.filter(([method]) => method.startsWith('Input.')).map(([method, params]) => [method, params]);
  };
  const touched = await run({ touch: true });
  assert.deepEqual(touched, [
    ['Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 200, id: 1 }] }],
    ['Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 110, y: 220, id: 1 }] }],
    ['Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }]]);
  const mouse = await run({ touch: false });
  assert.deepEqual(mouse.map(([method, params]) => [method, params.type, params.x, params.y, params.buttons]), [
    ['Input.dispatchMouseEvent', 'mouseMoved', 100, 200, 0],
    ['Input.dispatchMouseEvent', 'mousePressed', 100, 200, 1],
    ['Input.dispatchMouseEvent', 'mouseMoved', 110, 220, 1],
    ['Input.dispatchMouseEvent', 'mouseReleased', 110, 220, 0]]);
  const orphan = createCdpPage({ command: fakeConnection().command, sleep: noSleep, live: true });
  await assert.rejects(orphan.touch('move', 1, 1), error => error.code === 'ARGUMENT_INVALID');
});
