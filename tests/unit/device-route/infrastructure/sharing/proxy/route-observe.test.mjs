import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import vm from 'node:vm';
import { WebSocket, WebSocketServer } from 'ws';
import { startShareProxy } from '../../../../../../src/contexts/device-route/infrastructure/sharing/proxy/share-proxy.mjs';
import { observeScript, routeObserveScript } from '../../../../../../src/contexts/observation/infrastructure/capture/page/bootstrap/page-bootstrap.mjs';
import { injectObserver } from '../../../../../../src/contexts/device-route/domain/observed-page.mjs';
import { OBSERVE_REPORT_PATH, OBSERVE_SCRIPT_PATH } from '../../../../../../src/contexts/device-route/domain/observed-page.constants.mjs';
import { observedLog } from '../../../../../../src/contexts/observation/infrastructure/capture/collection/events/web-events.mjs';

const page = '<!doctype html><html><head><title>app</title></head><body>oi</body></html>';

async function route(t, handler) {
  const target = http.createServer(handler);
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const events = [];
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1', observe: { script: routeObserveScript, onEvents: batch => events.push(...batch) } });
  t.after(async () => { await share.stop(); target.close(); });
  const origin = new URL(share.url).origin;
  await fetch(share.url, { redirect: 'manual' });
  return { origin, events, share };
}

test('o script entra como a primeira coisa do <head>, ou no começo quando não há head', () => {
  const tag = `<script src="${OBSERVE_SCRIPT_PATH}"></script>`;
  assert.equal(injectObserver(page), `<!doctype html><html><head>${tag}<title>app</title></head><body>oi</body></html>`);
  assert.equal(injectObserver('<!doctype html><p>x</p>'), `<!doctype html>${tag}<p>x</p>`);
  assert.equal(injectObserver('<p>x</p>'), `${tag}<p>x</p>`);
});

test('a rota injeta o script no HTML mesmo comprimido pelo servidor, ajusta o tamanho e não toca no resto', async t => {
  const seen = [];
  const { origin, events } = await route(t, (req, res) => {
    seen.push(req.headers['accept-encoding']);
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', etag: 'x', 'content-length': Buffer.byteLength(page) }).end(page);
    else res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  const html = await fetch(origin + '/', { headers: { accept: 'text/html,application/xhtml+xml' } });
  const body = await html.text();
  assert.match(body, /<head><script src="\/__runner\/observe\.js"><\/script><title>/);
  assert.equal(Number(html.headers.get('content-length')), Buffer.byteLength(body));
  assert.equal(seen[0], 'identity');
  const script = await fetch(origin + OBSERVE_SCRIPT_PATH);
  assert.equal(script.status, 200);
  const served = await script.text();
  assert.match(served, /__runnerObserve/);
  assert.ok(served.indexOf('__runnerStore') >= 0 && served.indexOf('__runnerStore') < served.indexOf('__runnerObserve'), 'o gancho do store vem antes do observador, no primeiro script da página');
  assert.equal(await (await fetch(origin + '/api', { headers: { accept: 'application/json', 'content-type': 'application/json' } })).text(), '{"ok":true}');
  const api = events.find(event => event.url.endsWith('/api'));
  assert.equal(api.status, 200); assert.equal(api.responseBody.body, '{"ok":true}'); assert.equal(api.mimeType, 'application/json');
  assert.equal(events.find(event => event.url.endsWith('/')).bodiesNotStored, 'página do app');
  assert.equal(observedLog(api).channel, 'http');
});

test('a rota registra cada requisição que passa, com corpo só do que é dado (não de arquivo do app) e sem acesso para quem não foi autorizado', async t => {
  const { origin, events } = await route(t, (req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => req.url.endsWith('.js') ? res.writeHead(200, { 'content-type': 'text/javascript' }).end('x'.repeat(50)) : res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ got: body })));
  });
  await fetch(origin + '/main.js');
  await fetch(origin + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"u":1}' });
  const js = events.find(event => event.url.endsWith('main.js'));
  assert.equal(js.responseBody, undefined); assert.equal(js.bodiesNotStored, 'arquivo do app');
  const login = events.find(event => event.url.endsWith('/login'));
  assert.equal(login.method, 'POST'); assert.equal(login.status, 201); assert.equal(login.requestBody.body, '{"u":1}'); assert.equal(login.responseBody.body, '{"got":"{\\"u\\":1}"}');
  assert.equal(login.requestHeaders['content-type'], 'application/json');
});

test('o que a página reporta chega como eventos; sem autorização o relatório é recusado', async t => {
  const { origin, events } = await route(t, (_req, res) => res.end('x'));
  const sent = [{ kind: 'console', level: 'error', text: 'falhou' }, { kind: 'http', method: 'GET', url: 'https://api.example.test/x', status: 500 }];
  const response = await fetch(origin + OBSERVE_REPORT_PATH, { method: 'POST', body: JSON.stringify({ events: sent }) });
  assert.equal(response.status, 204);
  assert.deepEqual(events.slice(-2), sent);
  assert.equal((await fetch(origin + OBSERVE_REPORT_PATH, { method: 'POST', body: 'não é json' })).status, 204);
  const status = await new Promise(resolve => http.request(origin + OBSERVE_REPORT_PATH, { method: 'POST', headers: { host: 'outro.example.test' } }, res => resolve(res.statusCode)).end('{}'));
  assert.equal(status, 403, 'Host que não é o da rota não reporta nada');
});

test('o script da página reporta console, erro e requisição a outro host, e deixa a própria origem para a rota', async () => {
  const posted = [];
  const timers = [];
  const calls = [];
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() { calls.push('original'); } },
    location: { origin: 'http://app.test:1', href: 'http://app.test:1/' },
    URL, Error, JSON, Date, Object, String, Request: class { constructor(input, init) { this.url = new URL(input, 'http://app.test:1/').href; this.method = init?.method ?? 'GET'; this.headers = new Map(Object.entries(init?.headers ?? {})); this.headers.forEach = Map.prototype.forEach; } },
    setTimeout: fn => { timers.push(fn); return timers.length; },
    addEventListener(name, fn) { (sandbox.listeners[name] ??= []).push(fn); }, listeners: {},
  };
  const answer = { status: 200, headers: new Map([['content-type', 'application/json']]), clone() { return { text: async () => '{"a":1}' }; } };
  answer.headers.forEach = Map.prototype.forEach;
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) { posted.push(...JSON.parse(init.body).events); return {}; } return answer; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  sandbox.console.error('boom', { a: 1 });
  sandbox.listeners.error[0]({ message: 'quebrou', filename: 'app.js', lineno: 3 });
  await sandbox.fetch('https://api.example.test/v1', { method: 'POST', body: '{"q":1}', headers: { 'x-a': '1' } });
  await sandbox.fetch('/same-origin');
  await new Promise(resolve => setImmediate(resolve));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['original']);
  assert.deepEqual(posted.map(event => event.kind), ['console', 'exception', 'http']);
  assert.equal(posted[0].text, 'boom {"a":1}'); assert.equal(posted[0].level, 'error');
  assert.deepEqual([posted[2].method, posted[2].status, posted[2].requestBody.body, posted[2].responseBody.body], ['POST', 200, '{"q":1}', '{"a":1}']);
  assert.equal(posted.some(event => String(event.url).includes('same-origin')), false);
});

test('requisição que o servidor do app não atendeu aparece na Rede como falha, não some', async t => {
  const dead = http.createServer(); await new Promise(resolve => dead.listen(0, '127.0.0.1', resolve));
  const closed = dead.address().port; await new Promise(resolve => dead.close(resolve));
  const events = [];
  const share = await startShareProxy({ targetPort: closed, address: '127.0.0.1', observe: { script: routeObserveScript, onEvents: batch => events.push(...batch) } });
  t.after(() => share.stop());
  await fetch(share.url, { redirect: 'manual' });
  const origin = new URL(share.url).origin;
  assert.equal((await fetch(`${origin}/api/dado`)).status, 502);
  const failed = events.find(event => event.failed === true);
  assert.equal(failed?.url, `${origin}/api/dado`);
  assert.equal(observedLog(failed).severity, 'error');
  assert.match(observedLog(failed).message, /^GET falhou \/api\/dado/);
});

test('o que uma ponte nativa põe no lugar de fetch e de XMLHttpRequest depois do script também é visto, sem relatar duas vezes o que passa pelos dois', async () => {
  const posted = [], timers = [];
  const answer = { status: 200, headers: new Map([['content-type', 'application/json']]), clone() { return { text: async () => '{"native":true}' }; } };
  answer.headers.forEach = Map.prototype.forEach;
  class Bridge {
    constructor() { this.listeners = {}; this.status = 0; this.responseText = ''; this.responseType = ''; }
    open(method, url) { this.method = method; this.url = url; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    getAllResponseHeaders() { return 'Content-Type: application/json\r\n'; }
    send() { this.status = 201; this.responseText = '{"ok":1}'; this.listeners.loadend(); }
  }
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }, location: { origin: 'http://app.test:1', href: 'http://app.test:1/' }, URL, Error, JSON, Date, Object, String,
    Request: class { constructor(input, init) { this.url = new URL(input, 'http://app.test:1/').href; this.method = init?.method ?? 'GET'; this.headers = new Map(); this.headers.forEach = Map.prototype.forEach; } },
    setTimeout: fn => { timers.push(fn); return timers.length; }, addEventListener() {}, XMLHttpRequest: class Original {},
  };
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) { posted.push(...JSON.parse(init.body).events); return {}; } return answer; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  // The bridge loads later and replaces both: the Runner's own wrappers are no longer in the way.
  const beacon = sandbox.fetch;
  sandbox.fetch = async () => answer;
  sandbox.XMLHttpRequest = Bridge;
  await sandbox.fetch('https://api.example.test/auth', { method: 'POST', body: 'a=1' });
  const xhr = new sandbox.XMLHttpRequest();
  xhr.open('post', 'https://api.example.test/bff');
  xhr.send('{"q":1}');
  assert.ok(xhr instanceof Bridge);
  await new Promise(resolve => setImmediate(resolve));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posted.map(event => [event.method, event.url, event.status]), [['POST', 'https://api.example.test/auth', 200], ['POST', 'https://api.example.test/bff', 201]]);
  assert.equal(posted[1].responseBody.body, '{"ok":1}');
  assert.equal(typeof beacon, 'function');
});

test('a ponte nativa chama o plugin de HTTP direto: o script relata essas chamadas pela porta única dos plugins, com status, tempo, cabeçalhos e corpo', async () => {
  const posted = [], timers = [];
  const calls = [];
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }, location: { origin: 'http://app.test:1', href: 'http://app.test:1/' }, URL, URLSearchParams, Error, JSON, Date, Object, String, Array,
    setTimeout: fn => { timers.push(fn); return timers.length; }, setInterval: () => 1, clearInterval() {}, addEventListener() {},
    Capacitor: { nativePromise: async (plugin, method, options) => { calls.push([plugin, method]); return plugin === 'CapacitorHttp' ? { status: 201, headers: { 'Content-Type': 'application/json' }, data: { ok: 1 } } : 'outro'; } },
  };
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) { posted.push(...JSON.parse(init.body).events); return {}; } return {}; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  await sandbox.Capacitor.nativePromise('CapacitorHttp', 'post', { url: 'https://api.test/auth', headers: { a: '1' }, data: 'grant=x', params: { p: ['1', '2'] } });
  await sandbox.Capacitor.nativePromise('CapacitorSQLite', 'query', { statement: 'x' });
  await new Promise(resolve => setImmediate(resolve));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [['CapacitorHttp', 'post'], ['CapacitorSQLite', 'query']], 'as chamadas seguem para o nativo');
  assert.equal(posted.length, 1, 'só o HTTP é relatado');
  assert.deepEqual([posted[0].method, posted[0].url, posted[0].status, posted[0].requestBody.body, posted[0].responseBody.body, posted[0].mimeType], ['POST', 'https://api.test/auth?p=1&p=2', 201, 'grant=x', '{"ok":1}', 'application/json']);
  assert.equal(typeof posted[0].durationMs, 'number');
});

test('a ponte que chega depois do script, e ganha a porta dos plugins depois dela, é vista desde a primeira chamada', async () => {
  const posted = [], timers = [];
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }, location: { origin: 'http://app.test:1', href: 'http://app.test:1/' }, URL, URLSearchParams, Error, JSON, Date, Object, String, Array,
    setTimeout: fn => { timers.push(fn); return timers.length; }, addEventListener() {},
  };
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) { posted.push(...JSON.parse(init.body).events); return {}; } return {}; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  sandbox.Capacitor = {};
  sandbox.Capacitor.nativePromise = async () => ({ status: 200, headers: {}, data: 'ok' });
  await sandbox.Capacitor.nativePromise('CapacitorHttp', 'get', { url: 'https://api.test/first' });
  await new Promise(resolve => setImmediate(resolve));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posted.map(event => [event.method, event.url, event.status]), [['GET', 'https://api.test/first', 200]]);
});

test('um console do aparelho que falha ao exibir não quebra o código do app e o motivo fica no log', async () => {
  const posted = [], timers = [];
  const overflow = () => { throw new RangeError('Maximum call stack size exceeded.'); };
  const sandbox = {
    console: { log: overflow, info() {}, debug() {}, warn() {}, error() {} }, location: { origin: 'http://app.test:1', href: 'http://app.test:1/' }, URL, URLSearchParams, Error, JSON, Date, Object, String, Array,
    setTimeout: fn => { timers.push(fn); return timers.length; }, addEventListener() {},
  };
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) posted.push(...JSON.parse(init.body).events); return {}; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  assert.doesNotThrow(() => sandbox.console.log({ deep: true }));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posted.map(event => event.level), ['log', 'warn']);
  assert.match(posted[1].text, /não conseguiu exibir a mensagem anterior: RangeError/);
});

test('o HTTP nativo do Cordova (advanced-http) aparece na Rede pela porta única sendRequest, com sucesso, status de erro e falha sem resposta', async () => {
  const posted = [], timers = [], ready = [];
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }, location: { origin: 'http://app.test:1', href: 'http://app.test:1/' }, URL, URLSearchParams, Error, JSON, Date, Object, String, Array,
    setTimeout: fn => { timers.push(fn); return timers.length; }, setInterval: () => 1, clearInterval() {}, addEventListener() {},
    document: { addEventListener: (type, fn) => { if (type === 'deviceready') ready.push(fn); } },
  };
  sandbox.fetch = async (url, init) => { if (url === OBSERVE_REPORT_PATH) { posted.push(...JSON.parse(init.body).events); return {}; } return {}; };
  sandbox.window = sandbox;
  vm.runInNewContext(observeScript, sandbox);
  // The plugin arrives after the script, as Cordova loads plugins before deviceready.
  const answers = { '/ok': [true, { status: 200, headers: { 'content-type': 'application/json' }, data: '{"a":1}' }], '/401': [false, { status: 401, headers: {}, error: 'negado' }], '/off': [false, { status: -1, error: 'The Internet connection appears to be offline.' }] };
  sandbox.cordova = { plugin: { http: { sendRequest(url, options, success, failure) { const [ok, answer] = answers[new URL(url).pathname]; (ok ? success : failure)(answer); return 7; } } } };
  for (const fn of ready) fn();
  const seen = [];
  assert.equal(sandbox.cordova.plugin.http.sendRequest('https://api.test/ok', { method: 'post', data: { x: 1 }, headers: { h: '1' }, params: { q: 'a' } }, answer => seen.push(answer.status), () => {}), 7);
  sandbox.cordova.plugin.http.sendRequest('https://api.test/401', { method: 'get' }, () => {}, answer => seen.push(answer.status));
  sandbox.cordova.plugin.http.sendRequest('https://api.test/off', { method: 'get' }, () => {}, answer => seen.push(answer.status));
  for (const fn of timers.splice(0)) fn();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, [200, 401, -1], 'o app recebe as mesmas respostas');
  assert.deepEqual(posted.map(item => [item.method, item.url, item.status, item.failed ?? false]), [['POST', 'https://api.test/ok?q=a', 200, false], ['GET', 'https://api.test/401', 401, false], ['GET', 'https://api.test/off', undefined, true]]);
  assert.deepEqual([posted[0].requestBody.body, posted[0].responseBody.body, posted[0].requestHeaders.h], ['{"x":1}', '{"a":1}', '1']);
  assert.match(posted[2].errorText, /offline/);
});

test('canal de recarga que o servidor manda abrir no computador (localhost) chega pela rota do aparelho, também o de um projeto ligado, e recebe a mudança salva', async t => {
  const servers = new Map(), devices = new Set(), hosts = new Set();
  const project = async name => {
    const target = http.createServer((_req, res) => res.end('ok')), sockets = new WebSocketServer({ server: target, path: '/ng-cli-ws' }), origins = [];
    sockets.on('connection', (socket, req) => { origins.push([req.headers.host, req.headers.origin]); socket.send(name); });
    await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
    const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1', devices, hosts, servers, observe: { script: '', onEvents: () => {} } });
    t.after(async () => { await share.stop(); sockets.close(); target.close(); });
    return { port: target.address().port, route: new URL(share.url), share, sockets, origins };
  };
  const app = await project('app'), linked = await project('ligado');
  await fetch(app.share.url, { redirect: 'manual' });
  const opened = [];
  class PhoneSocket extends WebSocket { constructor(url, protocols) { super(url, protocols, { origin: app.route.origin }); opened.push(String(url)); } }
  const window = { WebSocket: PhoneSocket };
  vm.runInNewContext(await (await fetch(app.route.origin + OBSERVE_SCRIPT_PATH)).text(), { window, location: new URL(app.route.origin), URL, Proxy, Reflect });
  for (const [from, name] of [[app, 'app'], [linked, 'ligado']]) {
    const socket = new window.WebSocket(`ws://localhost:${from.port}/ng-cli-ws`);
    assert.ok(socket instanceof window.WebSocket);
    const messages = [];
    socket.on('message', data => messages.push(String(data)));
    await new Promise((resolve, reject) => { socket.once('error', reject); socket.once('message', resolve); });
    for (const client of from.sockets.clients) client.send('static-changed');
    await new Promise(resolve => socket.once('message', resolve));
    assert.deepEqual(messages, [name, 'static-changed']);
    assert.equal(opened.at(-1), `ws://${from.route.host}/ng-cli-ws`);
    assert.deepEqual(from.origins, [[`localhost:${from.port}`, `http://localhost:${from.port}`]]);
    socket.terminate();
  }
  assert.equal(window.WebSocket.OPEN, 1);
  for (const url of ['ws://localhost:1/outro', 'ws://api.exemplo.com:9/x']) { const socket = new window.WebSocket(url); socket.on('error', () => {}); socket.terminate(); assert.equal(opened.at(-1), url); }
});

test('a página que o servidor deixa pela metade não deixa o aparelho esperando para sempre', async t => {
  const { origin } = await route(t, (_req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'content-length': 100 }); res.write('<head>', () => res.destroy()); });
  await assert.rejects(fetch(origin + '/', { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(3000) }).then(response => response.text()), error => error.name !== 'TimeoutError');
});

test('o canal de recarga que o aparelho derruba também fecha do lado do servidor do app', async t => {
  let ended;
  const closed = new Promise(resolve => { ended = resolve; });
  const target = http.createServer();
  target.on('upgrade', (_req, socket) => { socket.on('error', () => {}); socket.on('end', () => socket.end()); socket.on('close', ended); socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'); });
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1' });
  t.after(async () => { await share.stop(); target.closeAllConnections(); target.close(); });
  await fetch(share.url, { redirect: 'manual' });
  const { port, host } = new URL(share.url);
  const socket = net.connect(Number(port), '127.0.0.1', () => socket.write(`GET /hmr HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n`));
  await new Promise(resolve => socket.once('data', resolve));
  socket.resetAndDestroy();
  assert.equal(await Promise.race([closed.then(() => 'closed'), new Promise(resolve => setTimeout(resolve, 3000, 'left open').unref())]), 'closed');
});

test('aparelho que desiste antes da resposta encerra o pedido no servidor do app, sem registrar falha dele', async t => {
  let ended;
  const gone = new Promise(resolve => { ended = resolve; });
  const { origin, events } = await route(t, (req, res) => { if (req.url === '/lento') res.once('close', () => ended('encerrado')); else res.end('ok'); });
  const giveUp = new AbortController();
  const asked = fetch(origin + '/lento', { signal: giveUp.signal }).catch(() => {});
  await new Promise(resolve => setTimeout(resolve, 50));
  giveUp.abort(); await asked;
  assert.equal(await Promise.race([gone, new Promise(resolve => setTimeout(() => resolve('ainda aberto'), 500))]), 'encerrado');
  assert.equal(events.some(event => event.failed), false);
});
