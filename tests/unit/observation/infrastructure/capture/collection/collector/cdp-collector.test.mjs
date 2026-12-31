import test from 'node:test';
import assert from 'node:assert/strict';
import { createCollector } from '../../../../../../../src/contexts/observation/infrastructure/capture/collection/collector/cdp-collector.mjs';

const tree = { $o: '', p: [['name', 'click'], ['params', { $o: '', p: [['id', 7], ['tags', { $a: 'Array', n: 2, p: ['a', 'b'] }]] }]] };

function setup(results = {}) {
  const batches = [], sent = [];
  const command = async (method, params) => {
    sent.push([method, params]);
    if (method === 'Runtime.callFunctionOn') { const answer = await results[params.objectId]?.(); if (answer === 'fail') throw new Error('gone'); return answer; }
    return {};
  };
  const collector = createCollector({ command, emit: events => batches.push(...events), flushMs: 60000 });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); collector.flush(); return batches; };
  return { collector, sent, settle, close: () => collector.close() };
}
const object = id => ({ type: 'object', objectId: id, preview: { subtype: undefined, properties: [] } });
const value = node => ({ result: { type: 'object', value: node } });

test('a requisição leva a pilha de quem a chamou, no formato do console', async () => {
  const { collector, settle } = setup();
  collector.onMessage('Network.requestWillBeSent', { requestId: '1', request: { url: 'http://app/api', method: 'GET', headers: {} }, timestamp: 1, type: 'Fetch',
    initiator: { type: 'script', stack: { callFrames: [{ functionName: 'load', url: 'http://app/main.js', lineNumber: 4, columnNumber: 2 }] } } });
  collector.onMessage('Network.loadingFinished', { requestId: '1', timestamp: 2 });
  const [event] = await settle();
  assert.deepEqual(event.initiator, [{ function: 'load', url: 'http://app/main.js', line: 5, column: 3 }]);
});

test('console de objeto aninhado sai completo, em texto e estruturado, e o objeto é liberado', async () => {
  const { collector, sent, settle, close } = setup({ a: async () => value(tree) });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'Track Event:' }, object('a')],
    stackTrace: { callFrames: [{ functionName: 'track', url: 'http://app/main.js', lineNumber: 9, columnNumber: 4 }] } });
  const [event] = await settle();
  assert.equal(event.text, 'Track Event: { name: "click", params: { id: 7, tags: [ "a", "b" ] } }');
  assert.deepEqual(event.args, ['Track Event:', tree]);
  assert.deepEqual(event.stack, [{ function: 'track', url: 'http://app/main.js', line: 10, column: 5 }]);
  assert.deepEqual([event.url, event.line], ['http://app/main.js', 10]);
  const call = sent.find(([method]) => method === 'Runtime.callFunctionOn')[1];
  assert.equal(call.returnByValue, true);
  assert.equal(call.arguments.length, 2);
  assert.ok(sent.some(([method, params]) => method === 'Runtime.releaseObject' && params.objectId === 'a'));
  close();
});

test('estrutura longa quebra em linhas e o limite que corta aparece no texto', async () => {
  const long = { $o: 'Pedido', p: [['descricao', 'x'.repeat(90)], ['filho', { $: '… (limite de 8 níveis)' }]] };
  const { collector, settle } = setup({ a: async () => value(long) });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [object('a')] });
  const [event] = await settle();
  assert.equal(event.text, `Pedido {\n  descricao: "${'x'.repeat(90)}",\n  filho: … (limite de 8 níveis)\n}`);
});

test('a ordem dos eventos se mantém quando a resolução termina fora de ordem', async () => {
  let release;
  const slow = new Promise(resolve => { release = resolve; });
  const { collector, settle } = setup({ slow: () => slow.then(() => value({ $: 'lento' })), fast: async () => value({ $: 'rápido' }) });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [object('slow')] });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [object('fast')] });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'depois' }] });
  await new Promise(resolve => setImmediate(resolve));
  release();
  assert.deepEqual((await settle()).map(event => event.text), ['lento', 'rápido', 'depois']);
});

test('se a leitura do objeto falha, vale o texto do preview', async () => {
  const { collector, settle } = setup({ a: async () => 'fail' });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'object', objectId: 'a', preview: { properties: [{ name: 'a', type: 'number', value: '1' }] } }] });
  const [event] = await settle();
  assert.equal(event.text, '{ a: 1 }');
  assert.equal(event.args, undefined);
});

test('WebKit: os parâmetros do console viram texto completo; sem parâmetros vale o texto', async () => {
  const { collector, settle } = setup({ a: async () => value(tree) });
  collector.onMessage('Console.messageAdded', { message: { level: 'log', text: 'Track Event: Object', url: 'http://app/a.js', line: 3, parameters: [{ type: 'string', value: 'Track Event:' }, object('a')] } });
  collector.onMessage('Console.messageAdded', { message: { level: 'error', text: 'ReferenceError: x is not defined', url: 'http://app/b.js', line: 8, stackTrace: { callFrames: [{ functionName: 'f', url: 'http://app/b.js', lineNumber: 8, columnNumber: 2 }] } } });
  const [first, second] = await settle();
  assert.match(first.text, /^Track Event: \{ name: "click"/);
  assert.deepEqual([first.url, first.line], ['http://app/a.js', 3]);
  assert.equal(second.text, 'ReferenceError: x is not defined');
  assert.deepEqual(second.stack, [{ function: 'f', url: 'http://app/b.js', line: 8, column: 2 }]);
});

test('console.error vazio nunca sai sem texto', async () => {
  const { collector, settle } = setup();
  collector.onMessage('Runtime.consoleAPICalled', { type: 'error', args: [], stackTrace: { callFrames: [{ functionName: '', url: 'http://app/a.js', lineNumber: 0, columnNumber: 0 }] } });
  const [event] = await settle();
  assert.equal(event.text, 'Erro sem mensagem (http://app/a.js:1)');
});

test('exceção: Error usa a primeira linha; valor lançado que não é Error é lido; sem nada, "Erro sem mensagem" com a origem', async () => {
  const { collector, settle } = setup({ o: async () => value({ $o: '', p: [['code', 42]] }) });
  const frames = { callFrames: [{ functionName: 'run', url: 'http://app/m.js', lineNumber: 4, columnNumber: 1 }] };
  collector.onMessage('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', lineNumber: 4, columnNumber: 1, url: 'http://app/m.js', stackTrace: frames,
    exception: { type: 'object', subtype: 'error', description: 'TypeError: falhou\n    at run (http://app/m.js:5:2)' } } });
  collector.onMessage('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', stackTrace: frames, exception: { type: 'object', objectId: 'o' } } });
  collector.onMessage('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught', exception: { type: 'string', value: 'texto solto' } } });
  collector.onMessage('Runtime.exceptionThrown', { exceptionDetails: { lineNumber: 2, url: 'http://app/n.js' } });
  const [error, object, string, nothing] = await settle();
  assert.equal(error.text, 'TypeError: falhou');
  assert.deepEqual([error.url, error.line, error.stack.length], ['http://app/m.js', 5, 1]);
  assert.equal(object.text, 'Uncaught { code: 42 }');
  assert.deepEqual(object.args, [{ $o: '', p: [['code', 42]] }]);
  assert.equal(string.text, 'Uncaught texto solto');
  assert.equal(nothing.text, 'Erro sem mensagem (http://app/n.js:3)');
});

test('o serializador corta ciclo, profundidade e tamanho, e lê Map, Set, Date, Error e getters sem executá-los', async () => {
  const { collector, sent, settle } = setup({ x: async () => value({ $: 'x' }) });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [object('x')] });
  await settle();
  const source = new Function(`return ${sent.find(([method]) => method === 'Runtime.callFunctionOn')[1].functionDeclaration}`)();
  const cycle = { name: 'a' }; cycle.self = cycle;
  assert.deepEqual(source.call(cycle, 8, 1e6), { $o: '', p: [['name', 'a'], ['self', { $: '[Circular]' }]] });
  const deep = { a: { b: { c: 1 } } };
  assert.deepEqual(source.call(deep, 2, 1e6), { $o: '', p: [['a', { $o: '', p: [['b', { $: '… (limite de 2 níveis)' }]] }]] });
  const big = { items: Array.from({ length: 5000 }, (_, at) => `item-${at}`) };
  const cut = JSON.stringify(source.call(big, 8, 4096));
  assert.ok(cut.length < 12000);
  assert.match(cut, /limite de 4 KB/);
  const mixed = source.call({ map: new Map([['k', 1]]), set: new Set([1]), date: new Date(0), error: new RangeError('r'), typed: new Uint8Array([1, 2]), nothing: undefined, fn() {} }, 8, 1e6);
  const by = Object.fromEntries(mixed.p);
  assert.deepEqual(by.map, { $o: 'Map(1)', p: [['k', 1]] });
  assert.deepEqual(by.set, { $a: 'Set', n: 1, p: [1] });
  assert.deepEqual(by.date, { $: '1970-01-01T00:00:00.000Z' });
  assert.match(by.error.$, /^RangeError: r/);
  assert.deepEqual(by.typed, { $a: 'Uint8Array', n: 2, p: [1, 2] });
  assert.deepEqual(by.nothing, { $: 'undefined' });
  assert.deepEqual(by.fn, { $: 'ƒ fn()' });
  assert.deepEqual(source.call({ get danger() { throw new Error('não deve rodar'); } }, 8, 1e6), { $o: '', p: [['danger', { $: '(getter)' }]] });
});

function network(clock) {
  const batches = [];
  const collector = createCollector({ command: async (method) => method === 'Network.getResponseBody' ? { body: '{"ok":true}', base64Encoded: false } : {}, emit: events => batches.push(...events), flushMs: 60000, now: () => clock.at });
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); collector.flush(); return batches; };
  return { collector, settle };
}
const webkitTiming = { startTime: 0, fetchStart: 0, requestStart: 1.2, responseStart: 8.4, responseEnd: 8.9 };
const webkitMetrics = { protocol: 'http/1.1', requestHeaderBytesSent: 210, requestBodyBytesSent: 0, responseHeaderBytesReceived: 180, responseBodyBytesReceived: 11, responseBodyDecodedSize: 11 };

test('WebKit com o cronômetro parado: os carimbos são iguais e a duração vem do tempo entre os eventos', async () => {
  const clock = { at: 1000 }, { collector, settle } = network(clock);
  collector.onMessage('Network.requestWillBeSent', { requestId: '7', frameId: 'f', loaderId: 'l', documentURL: 'http://app/', request: { url: 'http://app/a.json', method: 'GET', headers: {} }, timestamp: 0, walltime: 1764697419.1, initiator: { type: 'script' }, type: 'XHR' });
  clock.at = 1042;
  collector.onMessage('Network.responseReceived', { requestId: '7', frameId: 'f', loaderId: 'l', timestamp: 0, type: 'XHR', response: { url: 'http://app/a.json', status: 200, statusText: 'OK', headers: {}, mimeType: 'application/json', source: 'network', timing: webkitTiming } });
  collector.onMessage('Network.loadingFinished', { requestId: '7', timestamp: 0, metrics: webkitMetrics });
  const [event] = await settle();
  assert.equal(event.durationMs, 42);
  assert.equal(event.status, 200);
});

test('WebKit com carimbos que andam: vale a diferença dos carimbos do protocolo', async () => {
  const clock = { at: 5 }, { collector, settle } = network(clock);
  collector.onMessage('Network.requestWillBeSent', { requestId: '8', request: { url: 'http://app/b', method: 'GET', headers: {} }, timestamp: 12.5, type: 'Fetch' });
  clock.at = 900;
  collector.onMessage('Network.loadingFinished', { requestId: '8', timestamp: 12.75, metrics: webkitMetrics });
  const [event] = await settle();
  assert.equal(event.durationMs, 250);
});

test('Chrome: a duração vem dos carimbos do protocolo, em segundos', async () => {
  const clock = { at: 0 }, { collector, settle } = network(clock);
  collector.onMessage('Network.requestWillBeSent', { requestId: '9.1', loaderId: '9', documentURL: 'http://app/', request: { url: 'http://app/c', method: 'GET', headers: {} }, timestamp: 100.5, wallTime: 1764697419.1, initiator: { type: 'other' }, type: 'XHR' });
  clock.at = 7;
  collector.onMessage('Network.responseReceived', { requestId: '9.1', loaderId: '9', timestamp: 100.6, type: 'XHR', response: { url: 'http://app/c', status: 200, statusText: '', headers: {}, mimeType: 'application/json', timing: { requestTime: 100.5, receiveHeadersEnd: 90 } } });
  collector.onMessage('Network.loadingFinished', { requestId: '9.1', timestamp: 100.62, encodedDataLength: 60 });
  const [event] = await settle();
  assert.ok(Math.abs(event.durationMs - 120) < 1e-6);
});

test('redirecionamento com o cronômetro parado também tem duração medida', async () => {
  const clock = { at: 10 }, { collector, settle } = network(clock);
  collector.onMessage('Network.requestWillBeSent', { requestId: '3', request: { url: 'http://app/old', method: 'GET', headers: {} }, timestamp: 0, type: 'Document' });
  clock.at = 35;
  collector.onMessage('Network.requestWillBeSent', { requestId: '3', request: { url: 'http://app/new', method: 'GET', headers: {} }, timestamp: 0, type: 'Document', redirectResponse: { url: 'http://app/old', status: 302, statusText: 'Found', headers: { Location: '/new' }, mimeType: '' } });
  const [navigation, event] = await settle();
  assert.deepEqual([navigation.kind, navigation.url], ['navigation', 'http://app/old']);
  assert.equal(event.status, 302);
  assert.equal(event.durationMs, 25);
});

test('cada página que o app carrega vira um evento de navegação, sem repetir nos redirecionamentos; chamadas de API não contam; o tamanho transferido vai na requisição', async () => {
  const { collector, settle } = network({ at: 0 });
  collector.onMessage('Network.requestWillBeSent', { requestId: 'd1', request: { url: 'http://app/home?token=X', method: 'GET', headers: {} }, timestamp: 1, type: 'Document' });
  collector.onMessage('Network.requestWillBeSent', { requestId: 'x1', request: { url: 'http://app/api', method: 'GET', headers: {} }, timestamp: 1, type: 'XHR' });
  collector.onMessage('Network.responseReceived', { requestId: 'x1', response: { status: 200, headers: {}, mimeType: 'application/json' } });
  collector.onMessage('Network.loadingFinished', { requestId: 'x1', timestamp: 2, encodedDataLength: 1536 });
  const events = await settle();
  assert.deepEqual(events.filter(event => event.kind === 'navigation').map(event => event.url), ['http://app/home?token=X']);
  assert.equal(events.find(event => event.kind === 'http').size, 1536);
});

test('sem carimbos nem tempo de chegada, a duração não existe', async () => {
  const clock = { at: 50 }, { collector, settle } = network(clock);
  collector.onMessage('Network.requestWillBeSent', { requestId: '4', request: { url: 'http://app/d', method: 'GET', headers: {} }, timestamp: 3, type: 'XHR' });
  collector.onMessage('Network.loadingFinished', { requestId: '4', timestamp: 3 });
  const [event] = await settle();
  assert.equal(event.durationMs, undefined);
});

test('console com objeto lento e requisição que termina depois saem na ordem em que aconteceram', async () => {
  let release;
  const { collector, settle, close } = setup({ slow: () => new Promise(resolve => { release = () => resolve(value(tree)); }) });
  collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [object('slow')] });
  collector.onMessage('Network.requestWillBeSent', { requestId: 'r1', timestamp: 1, request: { method: 'GET', url: 'http://app/api' }, type: 'Fetch' });
  collector.onMessage('Network.responseReceived', { requestId: 'r1', response: { status: 200 } });
  collector.onMessage('Network.loadingFinished', { requestId: 'r1', timestamp: 2 });
  await new Promise(resolve => setImmediate(resolve));
  release();
  const events = await settle();
  assert.deepEqual(events.map(event => event.kind), ['console', 'http']);
  close();
});

test('o endereço do app é anunciado ao navegar de verdade e dentro do documento, sem frame filho; Page.enable que falha não derruba a ligação', async () => {
  const { collector, settle } = setup();
  collector.onMessage('Page.frameNavigated', { frame: { id: '1', url: 'https://app.exemplo.com/inicio' } });
  collector.onMessage('Page.frameNavigated', { frame: { id: '2', parentId: '1', url: 'https://anuncio.exemplo.com/' } });
  collector.onMessage('Page.navigatedWithinDocument', { url: 'https://app.exemplo.com/pedidos/7' });
  assert.deepEqual((await settle()).map(event => [event.kind, event.url]), [['location', 'https://app.exemplo.com/inicio'], ['location', 'https://app.exemplo.com/pedidos/7']]);
  const refused = [];
  const picky = createCollector({ command: async method => { refused.push(method); if (method === 'Page.enable') throw new Error('sem Page'); return {}; }, emit: () => {}, flushMs: 60000 });
  await picky.enable(false);
  assert.deepEqual(refused, ['Network.enable', 'Runtime.enable', 'Log.enable', 'Page.enable']);
  picky.close();
});

test('sem eventos nenhum timer fica acordando; com eventos, a entrega sai sozinha no prazo', async () => {
  const intervals = []; const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (...args) => { intervals.push(args); return realSetInterval(...args); };
  try {
    const batches = [];
    const collector = createCollector({ command: async () => ({}), emit: events => batches.push(...events), flushMs: 30 });
    assert.equal(intervals.length, 0);
    collector.onMessage('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'oi' }] });
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.equal(batches.length, 1);
    collector.close();
  } finally { globalThis.setInterval = realSetInterval; }
});

test('a pilha começa no código do app: o envoltório de console do Runner não entra nem vira a origem da linha', async () => {
  const { collector, settle, close } = setup({});
  collector.onMessage('Runtime.consoleAPICalled', { type: 'warn', args: [{ type: 'string', value: 'aviso' }],
    stackTrace: { callFrames: [{ functionName: '', url: 'http://192.168.0.4:4200/__runner/observe.js', lineNumber: 171, columnNumber: 33 }, { functionName: 'logger', url: 'http://app/main.js', lineNumber: 9, columnNumber: 4 }] } });
  const [event] = await settle();
  assert.deepEqual(event.stack, [{ function: 'logger', url: 'http://app/main.js', line: 10, column: 5 }]);
  assert.deepEqual([event.url, event.line], ['http://app/main.js', 10]);
  close();
});

test('WebKit com a pilha como lista ou como objeto: a requisição feita por código é registrada, também quando o endereço não é encontrado', async () => {
  const frame = { functionName: 'load', url: 'http://app/main.js', lineNumber: 4, columnNumber: 2 };
  for (const stackTrace of [[frame], { callFrames: [frame] }]) {
    const events = [];
    const collector = createCollector({ command: async () => ({}), emit: batch => events.push(...batch), flushMs: 1 });
    collector.onMessage('Network.requestWillBeSent', { requestId: '1', request: { url: 'https://cdn.example.com/entry.js', method: 'GET', headers: {} }, timestamp: 0, type: 'Script', initiator: { type: 'script', stackTrace } });
    collector.onMessage('Network.loadingFailed', { requestId: '1', timestamp: 0, errorText: 'host not found', canceled: false });
    await new Promise(resolve => setTimeout(resolve, 20));
    const [event] = events;
    assert.deepEqual([event?.kind, event?.url, event?.failed, event?.errorText], ['http', 'https://cdn.example.com/entry.js', true, 'host not found']);
    assert.deepEqual(event.initiator, [{ function: 'load', url: 'http://app/main.js', line: 4, column: 2 }]);
  }
});
