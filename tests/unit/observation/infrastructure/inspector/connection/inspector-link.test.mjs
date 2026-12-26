import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWebCommandBridge } from '../../../../../../src/contexts/devices/infrastructure/web/operations/web-command-bridge.mjs';
import { handleWebCommand, inspectorMethod } from '../../../../../../electron/web-sessions/control/web-control.mjs';
import vm from 'node:vm';
import { createAgentRegistry, linkFromSocket } from '../../../../../../src/contexts/observation/infrastructure/inspector/connection/agent-link.mjs';
import { agentPage } from '../../../../../../src/contexts/observation/infrastructure/inspector/connection/agent-page.mjs';
import { AGENT_FIELD_LIMIT, AGENT_MESSAGE_LIMIT } from '../../../../../../src/contexts/observation/infrastructure/inspector/connection/agent-page.constants.mjs';
import { createInspectorHub } from '../../../../../../src/contexts/observation/infrastructure/inspector/connection/hub.mjs';

const SESSION = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

test('a janela só encaminha os eventos da página enquanto alguém ouve, e o comando do inspetor leva a marca', () => {
  const sent = [];
  const bridge = createWebCommandBridge({ postMessage: message => sent.push(message) });
  const heard = [];
  const stop = bridge.subscribe(SESSION, (method, params) => heard.push([method, params]));
  const other = bridge.subscribe(SESSION, () => {});
  assert.deepEqual(sent, [{ channel: 'web.inspect', payload: { sessionId: SESSION, on: true } }]);
  assert.equal(bridge.receive({ channel: 'web.event', payload: { sessionId: SESSION, method: 'DOM.documentUpdated', params: {} } }), true);
  assert.deepEqual(heard, [['DOM.documentUpdated', {}]]);
  stop();
  assert.equal(sent.length, 1);
  other();
  assert.deepEqual(sent.at(-1), { channel: 'web.inspect', payload: { sessionId: SESSION, on: false } });
  void bridge.command(SESSION, 'DOM.getDocument', {}, true).catch(() => {});
  assert.equal(sent.at(-1).payload.inspector, true);
});

test('o inspetor abre os domínios do DevTools e nada do navegador; web.inspect liga e desliga o encaminhamento', async () => {
  for (const method of ['DOM.getDocument', 'CSS.getComputedStyleForNode', 'Network.enable', 'Page.addScriptToEvaluateOnNewDocument', 'Runtime.evaluate']) assert.equal(inspectorMethod(method), true, method);
  for (const method of ['Browser.close', 'Target.createTarget', 'Fetch.enable', 'Page.navigate', 'Security.disable']) assert.equal(inspectorMethod(method), false, method);
  const answers = [], toggled = [];
  const core = { postMessage: answer => answers.push(answer) };
  const open = () => ({ webContents: { debugger: { isAttached: () => true, sendCommand: async method => ({ method }) } } });
  handleWebCommand({ channel: 'web.inspect', payload: { sessionId: SESSION, on: true } }, { open, core, inspect: (id, on) => toggled.push([id, on]) });
  assert.deepEqual(toggled, [[SESSION, true]]);
  handleWebCommand({ id: 'c1', channel: 'web.command', payload: { sessionId: SESSION, method: 'DOM.getDocument', inspector: true } }, { open, core });
  handleWebCommand({ id: 'c2', channel: 'web.command', payload: { sessionId: SESSION, method: 'DOM.getDocument' } }, { open, core });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(answers.map(answer => [answer.id, answer.ok]).sort(), [['c1', true], ['c2', false]]);
});

test('o agente da página só carrega quando o inspetor o chama e a ligação vale até o socket cair', async () => {
  const registry = createAgentRegistry({ source: async () => 'agent();' });
  const written = [];
  const bell = Object.assign(new EventEmitter(), { write: chunk => written.push(chunk) });
  assert.equal(registry.listening(), false);
  registry.ring(bell);
  assert.equal(registry.listening(), true);
  assert.deepEqual(written, [': ok\n\n']);
  const waiting = registry.want(1000);
  assert.deepEqual(written.at(-1), 'data: load\n\n');
  const socket = Object.assign(new EventEmitter(), { send() {}, close() {} });
  registry.accept(socket);
  const link = await waiting;
  assert.ok(link);
  const states = [];
  registry.observe(state => states.push(state));
  socket.emit('close');
  await link.closed;
  assert.deepEqual(states, ['lost']);
  assert.equal(registry.link(), undefined);
  assert.equal(await registry.want(20), undefined);
});

test('o hub serve o frontend só a quem tem o segredo, só em 127.0.0.1, e fecha com a sessão', async () => {
  const assets = await mkdtemp(path.join(os.tmpdir(), 'mr-hub-'));
  await mkdir(assets, { recursive: true });
  await writeFile(path.join(assets, 'chii_app.html'), '<!doctype html><html><head><title>devtools</title></head></html>');
  const hub = createInspectorHub({ assetsDir: assets });
  const link = { command: async () => ({}), subscribe: () => () => {} };
  const { url } = await hub.open(SESSION, link);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[\w-]+\/ui\/chii_app\.html\?ws=/);
  const page = await fetch(url);
  assert.equal(page.status, 200);
  const body = await page.text();
  assert.match(body, /disableLocaleInfoBar/);
  assert.match(body, /"developer\.chrome\.com".*x-link\[href/s);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors runner:\/\/app/);
  assert.equal((await fetch(url.replace(/\/[\w-]+\/ui\//, '/segredo-errado/ui/'))).status, 404);
  // A malformed percent sequence in the address is a 404, not a crash of the server.
  assert.equal((await fetch(url.replace('chii_app.html', 'chii_app%E0%A4%A.html'))).status, 404);
  assert.equal((await fetch(url)).status, 200);
  assert.equal(hub.isOpen(SESSION), true);
  await hub.close(SESSION);
  assert.equal(hub.isOpen(SESSION), false);
  await assert.rejects(fetch(url));
});

test('mensagem grande demais do app derruba só a ligação do inspetor, não o Runner', async () => {
  const socket = Object.assign(new EventEmitter(), { terminated: 0, terminate() { this.terminated += 1; this.emit('close'); } });
  const link = linkFromSocket(socket);
  assert.doesNotThrow(() => socket.emit('error', new RangeError('Max payload size exceeded')));
  assert.equal(socket.terminated, 1);
  await link.closed;
});

test('ligação cuja página parou de responder não é entregue: é derrubada e o app é chamado de novo', async () => {
  const registry = createAgentRegistry({ source: async () => 'agent();' });
  const written = [];
  registry.ring(Object.assign(new EventEmitter(), { write: chunk => written.push(chunk) }));
  const dead = Object.assign(new EventEmitter(), { send() {}, close() {}, terminated: false, terminate() { this.terminated = true; this.emit('close'); } });
  const first = registry.want(50);
  registry.accept(dead);
  assert.ok(await first);
  await new Promise(resolve => setTimeout(resolve, 3100));
  const fresh = Object.assign(new EventEmitter(), { send() {}, close() {}, terminate() {} });
  const again = registry.want(6000);
  setTimeout(() => registry.accept(fresh), 4500);
  assert.ok(await again);
  assert.equal(dead.terminated, true);
  assert.equal(written.at(-1), 'data: load\n\n');
});

test('comando que a página nunca responde termina com PAGE_TIMEOUT em vez de ficar pendurado', async () => {
  const socket = Object.assign(new EventEmitter(), { sent: [], send(data) { this.sent.push(data); }, terminate() {} });
  const link = linkFromSocket(socket, 20);
  await assert.rejects(link.command('Page.metodoQueNaoExiste'), /PAGE_TIMEOUT/);
});

/** The agent's script run against a page of fakes: what the page's WebSocket carries and what its console warns. */
async function runAgent() {
  const sent = [], warned = [], sockets = [];
  let fromPage;
  class FakeSocket { constructor() { this.readyState = 1; sockets.push(this); setImmediate(() => this.onopen()); } send(data) { sent.push(data); } }
  const sandbox = { location: { protocol: 'http:', host: 'x' }, WebSocket: FakeSocket, console: { warn: text => warned.push(text) }, chobitsu: { setOnMessage: handler => { fromPage = handler; }, sendRawMessage() {} } };
  sandbox.window = sandbox;
  vm.runInNewContext(agentPage(''), sandbox);
  await new Promise(resolve => setImmediate(resolve));
  return { sent, warned, fromPage: message => fromPage(message), command: text => sockets[0].onmessage({ data: text }) };
}

const manyNodes = count => Array.from({ length: count }, (_, index) => ({ nodeId: index, nodeName: 'DIV', localName: 'div', attributes: ['class', 'item'] }));

test('o agente da página nunca manda uma mensagem acima do teto: o comando recebe erro com o tamanho e o app registra o aviso uma vez por método', async () => {
  const agent = await runAgent();
  const small = JSON.stringify({ id: 1, result: { ok: true } });
  agent.fromPage(small);
  assert.deepEqual(agent.sent, [small]);
  agent.command(JSON.stringify({ id: 7, method: 'DOM.getDocument' }));
  const big = JSON.stringify({ id: 7, result: { nodes: manyNodes(30000) } });
  assert.ok(big.length > AGENT_MESSAGE_LIMIT);
  agent.fromPage(big);
  assert.equal(agent.sent.length, 2);
  assert.ok(agent.sent[1].length < 300, 'o que sai é só o erro');
  const refused = JSON.parse(agent.sent[1]);
  assert.deepEqual([refused.id, refused.error.message, refused.error.data], [7, 'MESSAGE_TOO_LARGE', { method: 'DOM.getDocument', size: big.length }]);
  assert.match(agent.warned[0], /^\[Runner\] O inspetor recusou uma resposta de \d,\d MB \(DOM\.getDocument\)/);
  const event = JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { args: manyNodes(30000) } });
  agent.fromPage(event);
  assert.equal(agent.sent.length, 2, 'evento grande é descartado');
  assert.equal(agent.warned.length, 2);
  assert.match(agent.warned[1], /\(Runtime\.consoleAPICalled\)/, 'o evento diz de qual método veio');
  for (let again = 0; again < 3; again++) agent.fromPage(event);
  assert.equal(agent.warned.length, 2, 'o aviso não se repete: o console do app não enche');
});

test('texto longo dentro de uma mensagem grande vem cortado com o tamanho, e a mensagem segue inteira', async () => {
  const agent = await runAgent();
  agent.command(JSON.stringify({ id: 3, method: 'Debugger.getScriptSource' }));
  agent.fromPage(JSON.stringify({ id: 3, result: { scriptSource: 'x'.repeat(AGENT_MESSAGE_LIMIT * 2) } }));
  assert.equal(agent.sent.length, 1);
  assert.ok(agent.sent[0].length < AGENT_MESSAGE_LIMIT);
  const { result } = JSON.parse(agent.sent[0]);
  assert.equal(result.scriptSource.length < AGENT_FIELD_LIMIT + 60, true);
  assert.match(result.scriptSource, /… \[truncado: 2,0 MB no total\]$/);
  assert.deepEqual(agent.warned, []);
});

test('filhos demais de um nó chegam em um trecho que cabe no teto, com uma linha dizendo quantos ficaram de fora', async () => {
  const agent = await runAgent();
  agent.fromPage(JSON.stringify({ method: 'DOM.setChildNodes', params: { parentId: 5, nodes: manyNodes(30000) } }));
  assert.equal(agent.sent.length, 1);
  assert.ok(agent.sent[0].length <= AGENT_MESSAGE_LIMIT);
  const { params } = JSON.parse(agent.sent[0]);
  assert.equal(params.parentId, 5);
  const last = params.nodes.at(-1);
  assert.equal(last.nodeName, '#text');
  assert.match(last.nodeValue, /^… \d+ elementos omitidos/);
  assert.equal(params.nodes.length - 1 + Number(/\d+/.exec(last.nodeValue)[0]), 30000);
  assert.deepEqual(agent.warned, [], 'trecho cortado é o inspetor funcionando, não aviso no console do app');
});

test('abrir o inspetor duas vezes para a mesma página (juntas, ou de novo quando o agente conecta) dá o mesmo endereço e não derruba o frontend já ligado; outra página ganha endereço novo', async () => {
  const assets = await mkdtemp(path.join(os.tmpdir(), 'mr-hub-'));
  await writeFile(path.join(assets, 'chii_app.html'), '<!doctype html><html><head><title>devtools</title></head></html>');
  const hub = createInspectorHub({ assetsDir: assets });
  const link = { command: async () => ({}), subscribe: () => () => {} };
  const [first, second] = await Promise.all([hub.open(SESSION, link), hub.open(SESSION, link)]);
  assert.equal(first.url, second.url);
  const { WebSocket } = await import('ws');
  const frontend = new WebSocket(`ws://${new URL(first.url).searchParams.get('ws')}`, { origin: `http://${new URL(first.url).host}` });
  await new Promise((resolve, reject) => { frontend.once('open', resolve); frontend.once('error', reject); });
  let closed = false;
  frontend.once('close', () => { closed = true; });
  assert.equal((await hub.open(SESSION, link)).url, first.url);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(closed, false, 'o frontend segue ligado');
  const other = await hub.open(SESSION, { command: async () => ({}), subscribe: () => () => {} });
  assert.notEqual(other.url, first.url);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(closed, true, 'a página nova pede um frontend novo');
  await hub.close(SESSION);
});

test('o teto da mensagem conta bytes: texto acentuado que passa em caracteres mas não em bytes também é recusado', async () => {
  const agent = await runAgent();
  agent.command(JSON.stringify({ id: 9, method: 'DOM.getDocument' }));
  const accented = JSON.stringify({ id: 9, result: { nodes: Array.from({ length: 7000 }, () => ({ nodeValue: 'ç'.repeat(100) })) } });
  assert.ok(accented.length < AGENT_MESSAGE_LIMIT && Buffer.byteLength(accented) > AGENT_MESSAGE_LIMIT);
  agent.fromPage(accented);
  assert.equal(JSON.parse(agent.sent[0]).error.message, 'MESSAGE_TOO_LARGE');
});

test('filhos com texto acentuado também chegam cortados pelo tamanho em bytes, não recusados', async () => {
  const agent = await runAgent();
  const nodes = Array.from({ length: 4000 }, (_, index) => ({ nodeId: index + 10, nodeType: 3, nodeName: '#text', nodeValue: 'ã'.repeat(150), childNodeCount: 0 }));
  const message = JSON.stringify({ method: 'DOM.setChildNodes', params: { parentId: 5, nodes } });
  assert.ok(message.length < AGENT_MESSAGE_LIMIT * 1.2 && Buffer.byteLength(message) > AGENT_MESSAGE_LIMIT);
  agent.fromPage(message);
  assert.ok(Buffer.byteLength(agent.sent[0]) <= AGENT_MESSAGE_LIMIT);
  const { params } = JSON.parse(agent.sent[0]);
  assert.match(params.nodes.at(-1).nodeValue, /^… \d+ elementos omitidos/);
});

test('o inspetor não recebe o fluxo de console, rede e log da página (fica nos Logs); elementos, estilos e destaque passam', async () => {
  const { forInspector } = await import('../../../../../../src/contexts/observation/infrastructure/inspector/connection/hub.mjs');
  for (const method of ['Network.requestWillBeSent', 'Network.loadingFinished', 'Log.entryAdded', 'Runtime.consoleAPICalled', 'Runtime.exceptionThrown', 'Audits.issueAdded']) assert.equal(forInspector(method), false, method);
  for (const method of ['DOM.childNodeInserted', 'DOM.documentUpdated', 'CSS.styleSheetAdded', 'Overlay.inspectNodeRequested', 'Page.frameNavigated', 'Runtime.executionContextCreated', 'Debugger.scriptParsed']) assert.equal(forInspector(method), true, method);
});

test('o agente cria o global chobitsu mesmo quando a página já tem module, exports e define (AMD)', async () => {
  const source = '!function(A,e){"object"==typeof exports&&"undefined"!=typeof module?module.exports=e():"function"==typeof define&&define.amd?define(e):(A="undefined"!=typeof globalThis?globalThis:A||self).chobitsu=e()}(self,function(){return{setOnMessage(){},sendRawMessage(){}}});';
  class Socket { constructor() { this.readyState = 0; } }
  for (const page of [{ define: Object.assign(() => {}, { amd: true }) }, { module: { exports: {} }, exports: {} }]) {
    const sandbox = { location: { protocol: 'http:', host: 'x' }, WebSocket: Socket, console: { warn() {} }, ...page };
    sandbox.window = sandbox; sandbox.self = sandbox;
    vm.runInNewContext(agentPage(source), sandbox);
    assert.equal(typeof sandbox.chobitsu?.setOnMessage, 'function');
  }
});

test('o socket do agente não entra no gancho de rede do chobitsu: cada quadro enviado não vira outro evento enviado, sem fim', async () => {
  const sent = [];
  let fromPage;
  const Raw = class { constructor() { this.readyState = 1; setImmediate(() => this.onopen()); } send(data) { sent.push(data); } };
  // The chobitsu rule: a socket whose address carries the hide mark stays raw; any other reports every frame it sends as an event of the page.
  const Hooked = function (url) {
    const socket = new Raw();
    if (url.includes('__chobitsu-hide__=true')) return socket;
    const send = socket.send;
    socket.send = function (data) { fromPage(JSON.stringify({ method: 'Network.webSocketFrameSent', params: { payloadData: data } })); return send.call(this, data); };
    return socket;
  };
  const sandbox = { location: { protocol: 'http:', host: 'x' }, WebSocket: Hooked, console: { warn() {} }, chobitsu: { setOnMessage: handler => { fromPage = handler; }, sendRawMessage() {} } };
  sandbox.window = sandbox;
  vm.runInNewContext(agentPage(''), sandbox);
  await new Promise(resolve => setImmediate(resolve));
  fromPage(JSON.stringify({ id: 1, result: {} }));
  assert.deepEqual(sent, [JSON.stringify({ id: 1, result: {} })]);
});
