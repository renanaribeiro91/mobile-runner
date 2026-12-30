import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { devtoolsPids, startAndroidObserver } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/android/android-webview.mjs';

const UNIX = `Num RefCount Protocol Flags Type St Inode Path
0000: 00000002 00000000 00010000 0001 01 1234 @webview_devtools_remote_4321
0001: 00000002 00000000 00010000 0001 01 1235 @webview_devtools_remote_999
0002: 00000002 00000000 00010000 0001 01 1236 /dev/socket/zygote`;

class FakeSocket extends EventEmitter {
  static instances = [];
  constructor(url) { super(); this.url = url; FakeSocket.instances.push(this); setTimeout(() => this.emit('open'), 0); }
  addEventListener(name, handler, { once } = {}) { this[once ? 'once' : 'on'](name, handler); }
  send(text) {
    const { id, method } = JSON.parse(text);
    this.sent = [...(this.sent ?? []), method];
    const result = method === 'Network.getResponseBody' ? { body: '{"ok":true}', base64Encoded: false } : {};
    setTimeout(() => this.emit('message', { data: JSON.stringify({ id, result }) }), 0);
  }
  close() { setTimeout(() => this.emit('close'), 0); }
  push(method, params) { this.emit('message', { data: JSON.stringify({ method, params }) }); }
}

test('acha o socket do pid do app entre os do aparelho', () => {
  assert.deepEqual(devtoolsPids(UNIX), ['4321', '999']);
});

test('encaminha o socket, grava console e requisições, remove o forward ao parar e reconecta quando o app reinicia', async () => {
  FakeSocket.instances.length = 0;
  const calls = [], recorded = [], logs = [];
  let pid = '4321';
  const run = async (_file, args) => {
    calls.push(args.join(' '));
    if (args.includes('pidof')) return `${pid}\n`;
    if (args.includes('/proc/net/unix')) return UNIX.replace('999', '5555');
    if (args.includes('forward') && args.includes('tcp:0')) return '40123\n';
    return '';
  };
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record: events => recorded.push(...events), log: message => logs.push(message), pollMs: 20,
    fetchJson: async () => [{ type: 'page', url: 'http://localhost/', webSocketDebuggerUrl: 'ws://localhost:40123/devtools/page/A' }], WebSocketImpl: FakeSocket });
  await new Promise(resolve => setTimeout(resolve, 80));
  const first = FakeSocket.instances[0];
  assert.equal(first.url, 'ws://127.0.0.1:40123/devtools/page/A');
  assert.deepEqual(first.sent.slice(0, 3), ['Network.enable', 'Runtime.enable', 'Log.enable']);
  assert.ok(calls.includes('-s emulator-5554 forward tcp:0 localabstract:webview_devtools_remote_4321'));
  first.push('Runtime.consoleAPICalled', { type: 'error', args: [{ value: 'falhou' }] });
  first.push('Network.requestWillBeSent', { requestId: '1', request: { method: 'GET', url: 'https://api/a?x=1', headers: { Authorization: 'Bearer T' } }, timestamp: 1 });
  first.push('Network.responseReceived', { requestId: '1', response: { status: 200, mimeType: 'application/json', headers: {} } });
  first.push('Network.loadingFinished', { requestId: '1', timestamp: 1.1 });
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.ok(recorded.some(event => event.kind === 'console' && event.text === 'falhou'));
  const http = recorded.find(event => event.kind === 'http');
  assert.equal(http.url, 'https://api/a?x=1'); assert.equal(http.requestHeaders.Authorization, 'Bearer T'); assert.equal(http.responseBody.body, '{"ok":true}');
  first.close();
  pid = '5555';
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.ok(FakeSocket.instances.length >= 2, 'reconectou');
  assert.ok(logs.some(message => /reiniciou/.test(message)));
  await observer.stop();
  assert.ok(calls.some(call => call.includes('forward --remove tcp:40123')));
});

test('o controlador usa a mesma conexão do coletor: page() devolve a conexão enquanto a WebView está ligada e some quando fecha', async () => {
  FakeSocket.instances.length = 0;
  const run = async (_file, args) => args.includes('pidof') ? '4321\n' : args.includes('/proc/net/unix') ? UNIX : args.includes('tcp:0') ? '40123\n' : '';
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 20, WebSocketImpl: FakeSocket,
    fetchJson: async () => [{ type: 'page', url: 'http://localhost/', webSocketDebuggerUrl: 'ws://localhost:40123/devtools/page/A' }] });
  await new Promise(resolve => setTimeout(resolve, 80));
  const page = observer.page();
  assert.ok(page);
  const seen = [];
  page.subscribe(method => seen.push(method));
  await page.command('Runtime.evaluate', { expression: '1' });
  FakeSocket.instances[0].push('Runtime.consoleAPICalled', {});
  assert.deepEqual(seen, ['Runtime.consoleAPICalled']);
  assert.equal(FakeSocket.instances.length, 1, 'nenhuma segunda conexão');
  assert.ok(FakeSocket.instances[0].sent.includes('Runtime.evaluate'));
  await observer.stop();
  assert.equal(observer.page(), undefined);
});

test('onPage avisa quando a página do app liga e quando cai, para o inspetor reconectar sozinho', async () => {
  FakeSocket.instances.length = 0;
  const run = async (_file, args) => args.includes('pidof') ? '4321\n' : args.includes('/proc/net/unix') ? UNIX : args.includes('tcp:0') ? '40123\n' : '';
  const states = [];
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, onPage: attached => states.push(attached), pollMs: 20, WebSocketImpl: FakeSocket,
    fetchJson: async () => [{ type: 'page', url: 'http://localhost/', webSocketDebuggerUrl: 'ws://localhost:40123/devtools/page/A' }] });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.deepEqual(states, [true]);
  FakeSocket.instances[0].close?.();
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.deepEqual(states.slice(0, 3), [true, false, true]);
  await observer.stop();
});

class SilentSocket extends FakeSocket {
  constructor(url) { super(url); this.removeAllListeners('open'); }
  close() { setTimeout(() => { this.emit('error'); this.emit('close'); }, 0); }
}

test('parar com a conexão ainda abrindo termina na hora, sem esperar o aparelho', async () => {
  const run = async (_file, args) => args.includes('pidof') ? '4321\n' : args.includes('/proc/net/unix') ? UNIX : args.includes('tcp:0') ? '40123\n' : '';
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 20, WebSocketImpl: SilentSocket,
    fetchJson: async () => [{ type: 'page', url: 'http://localhost/', webSocketDebuggerUrl: 'ws://localhost:40123/devtools/page/A' }] });
  await new Promise(resolve => setTimeout(resolve, 80));
  const started = Date.now();
  await observer.stop();
  assert.ok(Date.now() - started < 500, 'o stop não ficou preso na conexão');
});

test('app aberto cuja WebView não oferece depuração: avisa uma vez com a causa; com a página ligada não avisa', async () => {
  const reasons = [];
  const run = async (_file, args) => args.includes('pidof') ? '4321\n' : args.includes('/proc/net/unix') ? 'Num RefCount\n0000: 00000002 00000000 00010000 0001 01 1236 /dev/socket/zygote' : '';
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 5, onUnavailable: reason => reasons.push(reason) });
  await new Promise(resolve => setTimeout(resolve, 150));
  await observer.stop();
  assert.deepEqual(reasons, ['not-debuggable']);
  const closed = [];
  const stopped = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run: async () => '', record() {}, pollMs: 5, onUnavailable: reason => closed.push(reason) });
  await new Promise(resolve => setTimeout(resolve, 80));
  await stopped.stop();
  assert.deepEqual(closed, [], 'app fechado não é WebView sem depuração');
});

test('sem socket de DevTools o aparelho é perguntado cada vez mais devagar; ligado, volta ao ritmo base', async () => {
  const stamps = [];
  const run = async (_file, args) => { if (args.includes('pidof')) { stamps.push(Date.now()); return '4321\n'; } return args.includes('/proc/net/unix') ? '' : ''; };
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 20, WebSocketImpl: FakeSocket, fetchJson: async () => [] });
  await new Promise(resolve => setTimeout(resolve, 400));
  await observer.stop();
  const gaps = stamps.slice(1).map((stamp, index) => stamp - stamps[index]);
  // 20, 40, 40...: o recuo máximo é 2x o ritmo base; dentro de 400 ms são ~10 perguntas, não as 20 de um intervalo fixo de 20 ms.
  assert.ok(stamps.length >= 6 && stamps.length <= 14, `perguntas: ${stamps.length}`);
  assert.ok(gaps.at(-1) > gaps[0], `o intervalo cresceu: ${gaps.join(', ')}`);
});

test('quando o processo do app muda, a busca volta ao ritmo base e o recuo nunca passa de 2x', async () => {
  const calls = []; let pid = '4321';
  const run = async (_file, args) => { if (args.includes('pidof')) { calls.push({ at: Date.now(), pid }); return `${pid}\n`; } return ''; };
  const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 60, WebSocketImpl: FakeSocket, fetchJson: async () => [] });
  await new Promise(resolve => setTimeout(resolve, 500));
  pid = '9999';
  await new Promise(resolve => setTimeout(resolve, 400));
  await observer.stop();
  const gaps = calls.slice(1).map((call, index) => call.at - calls[index].at);
  assert.ok(Math.max(...gaps) < 60 * 2 + 40, `o recuo passou de 2x: ${gaps.join(', ')}`);
  const first = calls.findIndex(call => call.pid === '9999');
  assert.ok(first > 0);
  assert.ok(calls[first + 1].at - calls[first].at < 60 + 35, `depois da troca a espera volta a ~60 ms: ${gaps.slice(first - 1).join(', ')}`);
});

test('com mais de uma página no app, liga na que está à vista; sem essa informação, na primeira página web', async () => {
  const page = (/** @type {string} */ name, /** @type {any} */ description, url = 'http://localhost/') => ({ type: 'page', url, webSocketDebuggerUrl: `ws://localhost:40123/devtools/page/${name}`, ...(description ? { description: typeof description === 'string' ? description : JSON.stringify(description) } : {}) });
  const shown = { attached: true, empty: false, visible: true }, covered = { attached: true, empty: true, visible: false }, loose = { attached: false, empty: true, visible: true };
  const run = async (_file, args) => args.includes('pidof') ? '4321\n' : args.includes('/proc/net/unix') ? UNIX : args.includes('tcp:0') ? '40123\n' : '';
  for (const [pages, chosen] of [
    [[page('A', covered), page('B', shown)], 'B'],
    [[page('A', loose), page('B', shown)], 'B'],
    [[page('A', covered), page('B', shown, 'file:///app/index.html')], 'B'],
    [[page('A', shown, 'about:blank'), page('B', covered)], 'B'],
    [[page('A', undefined, 'about:blank'), page('B')], 'B'],
    [[page('A', 'texto que não é JSON'), page('B')], 'A'],
    [[page('A', covered), page('B', covered)], 'A'],
  ]) {
    FakeSocket.instances.length = 0;
    const observer = startAndroidObserver({ adb: '/sdk/adb', serial: 'emulator-5554', appId: 'br.com.app', run, record() {}, pollMs: 20, WebSocketImpl: FakeSocket, fetchJson: async () => pages });
    await new Promise(resolve => setTimeout(resolve, 40));
    await observer.stop();
    assert.equal(FakeSocket.instances[0].url.at(-1), chosen, JSON.stringify(pages));
  }
});
