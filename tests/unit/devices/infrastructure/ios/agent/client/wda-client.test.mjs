import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeWda } from '../../../../../../support/devices/fake-wda.mjs';
import { createWdaClient } from '../../../../../../../src/contexts/devices/infrastructure/ios/agent/client/wda-client.mjs';

test('lê o estado, a tela, o app em primeiro plano e a árvore do WDA pelo HTTP', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  assert.equal((await client.status()).ready, true);
  assert.deepEqual(await client.screen(), { scale: 3, w: 402, h: 874 });
  assert.deepEqual(await client.activeApp(), { bundleId: 'com.apple.mobilesafari', name: '' });
  assert.equal((await client.source()).type, 'Application');
});

test('cada gesto vai ao endpoint do WDA com as coordenadas em pontos, numa só sessão', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  await client.tap(200, 632);
  await client.touchAndHold(10, 20, 1.5);
  await client.gesture([{ x: 200, y: 600, t: 0 }, { x: 200, y: 450, t: 80 }, { x: 200, y: 300, t: 200 }]);
  await client.keys('Olá ação 日本 😀');
  await client.pressButton('home');
  assert.equal(wda.state.sessions, 1);
  assert.deepEqual(wda.state.calls.map(call => [call.path, call.body]), [
    ['/wda/tap', { x: 200, y: 632 }],
    ['/wda/touchAndHold', { x: 10, y: 20, duration: 1.5 }],
    ['/actions', { actions: [{ type: 'pointer', id: 'finger', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: 200, y: 600 }, { type: 'pointerDown', button: 0 },
      { type: 'pointerMove', duration: 80, x: 200, y: 450 }, { type: 'pointerMove', duration: 120, x: 200, y: 300 }, { type: 'pointerUp', button: 0 }] }] }],
    ['/wda/keys', { value: ['Olá ação 日本 😀'] }],
    ['/wda/pressButton', { name: 'home' }],
  ]);
});

test('limpar acha o campo com o teclado e o esvazia', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  await createWdaClient({ port: wda.port }).clearActive();
  assert.deepEqual(wda.state.calls.map(call => [call.method, call.path]), [['GET', '/element/active'], ['POST', '/element/F1/clear']]);
});

test('o WDA que reiniciou e perdeu a sessão: abre outra e repete o comando uma vez', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  await client.tap(1, 2);
  wda.state.forgetSession();
  await client.tap(3, 4);
  assert.equal(wda.state.sessions, 2);
  assert.deepEqual(wda.state.calls.at(-1).body, { x: 3, y: 4 });
});

test('um botão que o aparelho não tem volta com as palavras do WDA; WDA fora do ar é WDA_UNAVAILABLE', async t => {
  const wda = await fakeWda();
  const client = createWdaClient({ port: wda.port });
  await assert.rejects(client.pressButton('volumeup'), error => error.code === 'DEVICE_OPERATION_FAILED' && /volumeup' is not supported/.test(error.details.reason));
  await wda.close();
  await assert.rejects(client.status(), { code: 'WDA_UNAVAILABLE' });
});

test('fechar a sessão espera a consulta que o WDA ainda responde: a sessão de automação não cai debaixo dela', async () => {
  const order = [];
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    order.push(`${init.method} ${path}`);
    if (path === '/session') return { ok: true, json: async () => ({ value: { sessionId: 's1' } }) };
    if (path.endsWith('/source')) { await slow; order.push('source respondeu'); }
    return { ok: true, json: async () => ({ value: {} }) };
  };
  const client = createWdaClient({ port: 1, fetchImpl });
  await client.tap(1, 1);
  const reading = client.source();
  await new Promise(resolve => setImmediate(resolve));
  const closing = client.close();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.ok(!order.includes('DELETE /session/s1'), 'ainda não fechou: a leitura segue em curso');
  release();
  await reading; await closing;
  assert.deepEqual(order.slice(-2), ['source respondeu', 'DELETE /session/s1']);
});

test('a consulta de prontidão é curta e abandonada: um encaminhamento travado não acumula conexões abertas por 30 s', async () => {
  const signals = [];
  const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => { signals.push(signal); signal.addEventListener('abort', () => reject(signal.reason)); });
  const client = createWdaClient({ port: 1, fetchImpl });
  const started = Date.now();
  await assert.rejects(client.status(), { code: 'WDA_UNAVAILABLE' });
  assert.ok(Date.now() - started < 4000, 'status must give up within seconds, not the 30 s of a command');
  assert.equal(signals[0].aborted, true);
});

test('locked lê /wda/locked e unlock chama /wda/unlock', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(`${init.method} ${new URL(url).pathname}`); return { ok: true, json: async () => ({ value: true }) }; };
  const client = createWdaClient({ port: 1, fetchImpl });
  assert.equal(await client.locked(), true);
  await client.unlock();
  assert.deepEqual(calls, ['GET /wda/locked', 'POST /wda/unlock']);
});

test('sem alerta, ler o alerta custa um pedido só; com alerta vêm o texto e os botões', async t => {
  const wda = await fakeWda(); t.after(wda.close);
  const client = createWdaClient({ port: wda.port });
  assert.equal(await client.alert(), null);
  assert.deepEqual(wda.state.alertCalls, ['/alert/text']);
  wda.state.alert = { text: 'Permitir?', buttons: ['Não', 'Sim'] };
  assert.deepEqual(await client.alert(), { text: 'Permitir?', buttons: ['Não', 'Sim'] });
});

test('o agente que não responde dentro do prazo marca que o pedido pode ter chegado; recusa de conexão não marca', async () => {
  const slow = createWdaClient({ port: 1, fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))), timeoutMs: 20 });
  await assert.rejects(slow.tap(1, 1), error => error.code === 'WDA_UNAVAILABLE' && error.details.maybeSent === true);
  const refused = createWdaClient({ port: 1, fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(refused.tap(1, 1), error => error.code === 'WDA_UNAVAILABLE' && error.details.maybeSent === undefined);
});
