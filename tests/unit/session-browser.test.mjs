import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { openSessionBrowser } from '../../electron/session-browser.mjs';

function fixture() {
  const sent = [], commands = [];
  const debuggerEvents = new EventEmitter();
  const contents = Object.assign(new EventEmitter(), { gone: false, isDestroyed() { return this.gone; }, getURL: () => BrowserWindow.last?.url ?? '', loads: [], debugger: Object.assign(debuggerEvents, {
    attached: false, attaches: 0, attach() { if (contents.gone) throw new Error('attach on destroyed page'); this.attached = true; this.attaches++; }, isAttached() { if (contents.gone) throw new Error('debugger of destroyed page'); return this.attached; }, detach() { this.attached = false; },
    sendCommand: async command => { commands.push(command); return command === 'Network.getResponseBody' ? { body: '{"ok":true}', base64Encoded: false } : undefined; } }) });
  class BrowserWindow extends EventEmitter {
    constructor(options) { super(); this.options = options; this.webContents = contents; BrowserWindow.last = this; }
    async loadURL(url) { this.url = url; contents.loads.push(url); }
    isDestroyed() { return Boolean(this.destroyed); }
    destroy() { contents.gone = true; contents.emit('destroyed'); this.destroyed = true; this.emit('closed'); }
  }
  return { BrowserWindow, contents, sent, commands, emit: (method, params) => contents.debugger.emit('message', {}, method, params) };
}

test('janela da sessão isolada grava console, exceções e requisições até fechar', async () => {
  const f = fixture();
  const browser = openSessionBrowser({ sessionId: 's1', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: payload => f.sent.push(payload), startProxy: async () => null });
  const { options } = f.BrowserWindow.last;
  assert.equal(options.webPreferences.partition, 'mr-session-s1');
  assert.equal(options.webPreferences.sandbox, true); assert.equal(options.webPreferences.nodeIntegration, false);
  assert.equal(options.show, false); assert.equal(options.webPreferences.backgroundThrottling, false);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(f.contents.loads, ['about:blank', 'http://127.0.0.1:4200/']);
  assert.deepEqual(f.commands, ['Network.enable', 'Runtime.enable', 'Log.enable', 'Page.enable', 'Page.addScriptToEvaluateOnNewDocument']);
  f.commands.length = 0;
  f.emit('Runtime.consoleAPICalled', { type: 'warning', args: [{ value: 'olá' }, { description: 'Objeto' }] });
  f.emit('Runtime.consoleAPICalled', { type: 'log', args: [{ value: 'trackEvent' }, { type: 'object', description: 'Object', preview: { type: 'object', overflow: true, properties: [
    { name: 'evento', type: 'string', value: 'login' }, { name: 'tentativas', type: 'number', value: '2' },
    { name: 'itens', type: 'object', subtype: 'array', value: 'Array(2)', valuePreview: { type: 'object', subtype: 'array', properties: [{ name: '0', type: 'string', value: 'a' }, { name: '1', type: 'number', value: '1' }] } }] } },
    { type: 'object', subtype: 'error', description: 'Error: falhou', preview: { type: 'object', subtype: 'error', properties: [] } }] });
  f.emit('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', exception: { description: 'TypeError: x\n    at y' } } });
  f.emit('Network.requestWillBeSent', { requestId: '1', request: { method: 'GET', url: 'https://api.exemplo.com/a?token=SEGREDO', headers: { Authorization: 'Bearer SEGREDO' } }, timestamp: 10 });
  f.emit('Network.requestWillBeSentExtraInfo', { requestId: '1', headers: { Cookie: 'sid=1' } });
  f.emit('Network.responseReceived', { requestId: '1', response: { status: 200, mimeType: 'application/json', headers: { 'content-type': 'application/json' } } });
  f.emit('Network.loadingFinished', { requestId: '1', timestamp: 10.25 });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.BrowserWindow.last.url, 'http://127.0.0.1:4200/');
  browser.close();
  assert.equal(f.sent.length, 1);
  const events = f.sent[0].events;
  assert.deepEqual(events[0], { kind: 'console', level: 'warning', text: 'olá Objeto' });
  assert.deepEqual(events[1], { kind: 'console', level: 'log', text: 'trackEvent { evento: "login", tentativas: 2, itens: ["a", 1], … } Error: falhou' });
  assert.deepEqual(events[2], { kind: 'exception', text: 'TypeError: x' });
  assert.equal(events[3].status, 200); assert.equal(events[3].durationMs, 250);
  assert.equal(events[3].url, 'https://api.exemplo.com/a?token=SEGREDO');
  assert.equal(events[3].requestHeaders.Authorization, 'Bearer SEGREDO'); assert.equal(events[3].requestHeaders.Cookie, 'sid=1');
  assert.deepEqual(events[3].responseBody, { body: '{"ok":true}', base64Encoded: false });
  assert.equal(f.BrowserWindow.last.destroyed, true);
  assert.equal(f.contents.debugger.attached, false);
  assert.equal(f.contents.debugger.listenerCount('message'), 0);
});

test('a ligação do depurador que cai é refeita sozinha: o inspetor é avisado, o gancho do store volta e a janela segue', async () => {
  const f = fixture();
  const states = [];
  const browser = openSessionBrowser({ sessionId: 's3', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: () => {}, notify: state => states.push(state), startProxy: async () => null });
  f.commands.length = 0;
  f.contents.debugger.attached = false;
  f.contents.debugger.emit('detach', {}, 'target closed');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(states, ['restarting', 'ready']);
  assert.equal(f.contents.debugger.attached, true);
  assert.ok(f.commands.includes('Page.addScriptToEvaluateOnNewDocument'));
  browser.close();
  assert.equal(f.contents.debugger.listenerCount('detach'), 0);
  f.contents.debugger.emit('detach', {}, 'target closed');
  assert.deepEqual(states, ['restarting', 'ready']);
});

test('a janela da sessão manda o HTTPS por um túnel local antes de carregar e o fecha com a janela', async () => {
  const f = fixture();
  const rules = []; let stopped = 0;
  f.contents.session = { setProxy: async config => { rules.push(config.proxyRules); } };
  const browser = openSessionBrowser({ sessionId: 's2', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: () => {}, startProxy: async () => ({ port: 4321, stop: async () => { stopped += 1; } }) });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(rules, ['https=http://127.0.0.1:4321']);
  assert.equal(f.BrowserWindow.last.url, 'http://127.0.0.1:4200/');
  browser.close();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(stopped, 1);
});

test('a janela só aceita comando do agente depois de carregar o endereço da sessão', async () => {
  const f = fixture();
  const browser = openSessionBrowser({ sessionId: 's2', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: () => {}, startProxy: async () => null });
  assert.equal(browser.ready(), false);
  await new Promise(resolve => setTimeout(resolve, 10));
  f.BrowserWindow.last.url = 'about:blank';
  f.contents.emit('did-finish-load');
  assert.equal(browser.ready(), false);
  f.BrowserWindow.last.url = 'http://127.0.0.1:4200/';
  f.contents.emit('did-finish-load');
  assert.equal(browser.ready(), true);
  browser.close();
});

test('fechar a janela não religa o debugger nem toca a página destruída', async () => {
  const f = fixture();
  openSessionBrowser({ sessionId: 's9', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: () => {}, startProxy: async () => null });
  await new Promise(resolve => setTimeout(resolve, 5));
  const attaches = f.contents.debugger.attaches;
  f.contents.debugger.attached = false;
  f.contents.debugger.emit('detach', {}, 'target closed');
  f.contents.gone = true;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.contents.debugger.attaches, attaches);
  assert.doesNotThrow(() => f.BrowserWindow.last.emit('closed'));
  assert.doesNotThrow(() => f.contents.emit('destroyed'));
});

test('protocolo que não responde nunca impede o app de abrir', async () => {
  const f = fixture();
  f.contents.debugger.sendCommand = () => new Promise(() => {});
  openSessionBrowser({ sessionId: 's10', url: 'http://127.0.0.1:4200/', BrowserWindow: f.BrowserWindow, send: () => {}, startProxy: async () => null });
  await new Promise(resolve => setTimeout(resolve, 3200));
  assert.deepEqual(f.contents.loads, ['about:blank', 'http://127.0.0.1:4200/']);
});
