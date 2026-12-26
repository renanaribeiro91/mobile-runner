import test from 'node:test';
import assert from 'node:assert/strict';
import { navigatePage, readPage } from '../../../../../../src/contexts/devices/application/session/flow/page-navigation.mjs';
import { observeScript } from '../../../../../../src/contexts/observation/infrastructure/capture/page/bootstrap/page-bootstrap.mjs';

const cdp = (entries, currentIndex, sent = []) => async (method, params) => { sent.push([method, params]); if (method === 'Page.getNavigationHistory') return { currentIndex, entries }; return {}; };
/** A protocol without the history list (the iPhone's): only the page itself can say where it is. */
const bare = (page, sent = []) => async (method, params) => {
  sent.push([method, params]);
  if (method === 'Runtime.evaluate' && /location\.href/.test(params.expression)) return { result: { value: JSON.stringify(page) } };
  if (method === 'Page.getNavigationHistory') throw new Error('not found');
  return {};
};
const entries = [{ id: 1, url: 'https://a.test/' }, { id: 2, url: 'https://a.test/b' }, { id: 3, url: 'https://a.test/c' }];

test('a barra lê o endereço e o que dá para fazer do histórico do WebView', async () => {
  assert.deepEqual(await readPage({ run: cdp(entries, 1), platform: 'android' }), { url: 'https://a.test/b', webview: true, canGoBack: true, canGoForward: true });
  assert.deepEqual(await readPage({ run: cdp(entries, 0), platform: 'web' }), { url: 'https://a.test/', webview: true, canGoBack: false, canGoForward: true });
});

test('no iPhone (protocolo sem lista de histórico) a barra lê a página pelo próprio endereço e pelo tamanho do histórico, igual ao resto', async () => {
  assert.deepEqual(await readPage({ run: bare({ u: 'https://app.test/inicio', n: 3 }), platform: 'ios' }), { url: 'https://app.test/inicio', webview: true, canGoBack: true, canGoForward: true });
  assert.equal((await readPage({ run: bare({ u: 'https://app.test/', n: 1 }), platform: 'ios' })).canGoBack, false);
  const sent = [];
  const run = bare({ u: 'https://app.test/', n: 2 }, sent);
  await navigatePage({ run, platform: 'ios', control: {}, action: 'back' });
  await navigatePage({ run, platform: 'ios', control: {}, action: 'forward' });
  assert.deepEqual(sent.filter(([m, p]) => m === 'Runtime.evaluate' && !/location\.href/.test(p.expression)).map(([, p]) => p.expression), ['history.back()', 'history.forward()']);
});

test('quando a leitura do histórico falha, Voltar fica desabilitado e a nota diz o motivo; na web não inventa nota', async () => {
  const broken = async () => { throw new Error('fechou'); };
  assert.deepEqual(await readPage({ run: broken, platform: 'android', url: 'https://x.test/' }), { url: 'https://x.test/', webview: true, canGoBack: false, canGoForward: false, note: 'Não foi possível ler o histórico da página agora.' });
  assert.deepEqual(await readPage({ run: broken, platform: 'web', serverUrl: 'http://127.0.0.1:4200' }), { url: 'http://127.0.0.1:4200', webview: true, canGoBack: false, canGoForward: false });
});

test('tela nativa sem WebView: só Voltar (tecla do aparelho); o resto diz que não se aplica', async () => {
  const pressed = [];
  const control = { send: async (...args) => { pressed.push(args); } };
  assert.deepEqual(await readPage({ run: null, platform: 'android' }), { url: null, webview: false, canGoBack: true, canGoForward: false });
  await navigatePage({ run: null, platform: 'android', control, action: 'back' });
  assert.deepEqual(pressed[0].slice(0, 2), ['press', { key: 'back', check: false }]);
  await assert.rejects(navigatePage({ run: null, platform: 'android', control, action: 'reload' }), { code: 'OPERATION_UNSUPPORTED' });
});

test('endereço digitado: http(s) navega no WebView; esquema do app abre como deep link; na web só http(s) vale', async () => {
  const sent = [], opened = [];
  const control = { operate: async (...args) => { opened.push(args); } };
  await navigatePage({ run: cdp(entries, 0, sent), platform: 'ios', control, action: 'go', url: 'https://novo.test/x' });
  assert.deepEqual(sent.at(-1), ['Page.navigate', { url: 'https://novo.test/x' }]);
  await navigatePage({ run: cdp(entries, 0), platform: 'ios', control, action: 'go', url: 'meuapp://perfil/1' });
  assert.deepEqual(opened[0].slice(0, 3), ['app', 'open_url', { params: { url: 'meuapp://perfil/1' } }]);
  await assert.rejects(navigatePage({ run: cdp(entries, 0), platform: 'web', control, action: 'go', url: 'meuapp://x' }), { code: 'ARGUMENT_INVALID' });
  await assert.rejects(navigatePage({ run: cdp(entries, 0), platform: 'android', control, action: 'go', url: 'texto solto' }), { code: 'ARGUMENT_INVALID' });
});

test('o observador da página anuncia o endereço ao abrir e a cada mudança de rota, para a barra do iPhone e do Android', () => {
  assert.match(observeScript, /kind: 'location', url: location\.href/);
  for (const needle of ["'pushState'", "'replaceState'", "'popstate'", "'hashchange'"]) assert.ok(observeScript.includes(needle), needle);
});
