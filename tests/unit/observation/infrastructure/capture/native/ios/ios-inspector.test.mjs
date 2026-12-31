import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { decodeBinary, encodeBinary, decodeXml, encodeXml } from '../../../../../../../src/shared/text/plain/plist.mjs';
import { startIosObserver } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector.mjs';
import { openSimulatorSocket, simulatorSocketPaths } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector-socket.mjs';

test('plist binário e XML devolvem o que receberam', () => {
  const value = { __selector: '_rpc_forwardSocketData:', __argument: { WIRConnectionIdentifierKey: 'AB-1', WIRSocketDataKey: Buffer.from('{"id":1}'), ligado: true, n: 7, grande: 2 ** 40, lista: ['é', { a: 1 }], longo: 'x'.repeat(40), blob: Buffer.alloc(300, 1) } };
  assert.deepEqual(decodeBinary(encodeBinary(value)), value);
  assert.deepEqual(decodeXml(encodeXml(value)), value);
});

test('acha o socket do Web Inspector do Simulator na saída do lsof', () => {
  const listing = 'launchd_s 123 u 5u unix 0x1 0t0 /private/tmp/com.apple.launchd.AbC/com.apple.webinspectord_sim.socket\nlaunchd_s 123 u 6u unix 0x2 0t0 /private/tmp/com.apple.launchd.AbC/outro.socket';
  assert.deepEqual(simulatorSocketPaths(listing), ['/private/tmp/com.apple.launchd.AbC/com.apple.webinspectord_sim.socket']);
  assert.deepEqual(simulatorSocketPaths('launchd_s 29205 renans 8u unix 0x1c77 0t0 /private/var/tmp/com.apple.launchd.2bQTP8HG1b/com.apple.webinspectord_sim.socket'), ['/private/var/tmp/com.apple.launchd.2bQTP8HG1b/com.apple.webinspectord_sim.socket']);
});

const SIM_A = 'AAAAAAAA-0000-0000-0000-00000000000A', SIM_B = 'BBBBBBBB-0000-0000-0000-00000000000B';
const lsofTwo = ['launchd_s 111 u 5u unix 0x1 0t0 /private/tmp/com.apple.launchd.AAA/com.apple.webinspectord_sim.socket',
  'launchd_s 222 u 5u unix 0x2 0t0 /private/tmp/com.apple.launchd.BBB/com.apple.webinspectord_sim.socket'].join('\n');
const psTwo = [`  111 /Runtimes/iOS.simruntime/sbin/launchd_sim /Users/u/Library/Developer/CoreSimulator/Devices/${SIM_A}/data/var/run/launchd_bootstrap.plist`,
  `  222 /Runtimes/iOS.simruntime/sbin/launchd_sim /Users/u/Library/Developer/CoreSimulator/Devices/${SIM_B}/data/var/run/launchd_bootstrap.plist`, '  333 /usr/bin/other'].join('\n');

test('com dois Simuladores ligados, o console vem só do socket do aparelho da sessão', async () => {
  assert.deepEqual(simulatorSocketPaths(lsofTwo, '222'), ['/private/tmp/com.apple.launchd.BBB/com.apple.webinspectord_sim.socket']);
  const run = async file => file.endsWith('lsof') ? lsofTwo : psTwo;
  await assert.rejects(openSimulatorSocket(run, { udid: SIM_B }), /\/private\/tmp\/com\.apple\.launchd\.BBB\//);
  await assert.rejects(openSimulatorSocket(run, { udid: SIM_A }), /\/private\/tmp\/com\.apple\.launchd\.AAA\//);
  await assert.rejects(openSimulatorSocket(run, { udid: 'CCCCCCCC-0000-0000-0000-00000000000C' }), /INSPECTOR_UNAVAILABLE/, 'aparelho desligado não lê o de outro');
});

const frame = (selector, argument) => { const body = encodeBinary({ __selector: selector, __argument: argument }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); };

/** A Web Inspector that speaks the real framing and the target-based protocol, with one page of one app. */
async function fakeInspector(directory, { withPage = true, bundleKey = 'br.com.app', extraApps = {}, pageIds = [1], silent = [] } = {}) {
  const sockets = new Set(), seen = [];
  const server = net.createServer(socket => {
    sockets.add(socket);
    let pending = Buffer.alloc(0), argumentOf;
    const toApp = message => socket.write(frame('_rpc_applicationSentData:', { WIRApplicationIdentifierKey: 'PID:1', WIRMessageDataKey: Buffer.from(JSON.stringify(message)) }));
    const toTarget = inner => toApp({ method: 'Target.dispatchMessageFromTarget', params: { targetId: 'page-1', message: JSON.stringify(inner) } });
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
        const length = pending.readUInt32BE(0), message = decodeBinary(pending.subarray(4, 4 + length)); pending = pending.subarray(4 + length);
        argumentOf = message.__argument; seen.push(message.__selector);
        if (message.__selector === '_rpc_getConnectedApplications:') socket.write(frame('_rpc_reportConnectedApplicationList:', { WIRApplicationDictionaryKey: { ...extraApps, 'PID:1': { WIRApplicationIdentifierKey: 'PID:1', WIRApplicationBundleIdentifierKey: bundleKey } } }));
        else if (message.__selector === '_rpc_forwardGetListing:') socket.write(frame('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: (typeof withPage === 'function' ? withPage() : withPage) ? Object.fromEntries(pageIds.map(id => [id, { WIRPageIdentifierKey: id, WIRTypeKey: 'WIRTypeWebPage', WIRURLKey: `capacitor://localhost/${id}` }])) : {} }));
        else if (message.__selector === '_rpc_forwardSocketSetup:') { seen.push(`page:${message.__argument.WIRPageIdentifierKey}`); toApp({ method: 'Target.targetCreated', params: { targetInfo: { targetId: 'frame-9', type: 'frame' } } }); toApp({ method: 'Target.targetCreated', params: { targetInfo: { targetId: 'page-1', type: 'page' } } }); }
        else if (message.__selector === '_rpc_forwardSocketData:') {
          const outer = JSON.parse(Buffer.from(argumentOf.WIRSocketDataKey).toString());
          const request = JSON.parse(outer.params.message);
          seen.push(request.method);
          if (!silent.includes(request.method)) toTarget({ id: request.id, result: request.method === 'Network.getResponseBody' ? { body: '{"ok":true}', base64Encoded: false } : {} });
          if (request.method === 'Network.enable') setTimeout(() => {
            toTarget({ method: 'Console.messageAdded', params: { message: { level: 'error', text: 'falhou no iPhone' } } });
            toTarget({ method: 'Network.requestWillBeSent', params: { requestId: 'r1', request: { method: 'POST', url: 'https://api/x?t=1', headers: { Cookie: 'sid=1' }, postData: 'a=1' }, timestamp: 5 } });
            toTarget({ method: 'Network.responseReceived', params: { requestId: 'r1', response: { status: 201, mimeType: 'application/json', headers: { 'Set-Cookie': 'sid=2' } } } });
            toTarget({ method: 'Network.loadingFinished', params: { requestId: 'r1', timestamp: 5.2 } });
          }, 20);
        }
      }
    });
    socket.on('close', () => sockets.delete(socket));
  });
  const file = path.join(directory, 'inspector.socket');
  await new Promise(resolve => server.listen(file, resolve));
  const tell = (selector, argument) => { for (const socket of sockets) socket.write(frame(selector, argument)); };
  return { file, seen, tell, emit: message => { for (const socket of sockets) socket.write(frame('_rpc_applicationSentData:', { WIRApplicationIdentifierKey: 'PID:1', WIRMessageDataKey: Buffer.from(JSON.stringify(message)) })); }, open: () => sockets.size, drop: () => { for (const socket of sockets) socket.destroy(); }, close: () => { for (const socket of sockets) socket.destroy(); server.close(); } };
}

test('pelo Web Inspector, grava console e rede completos do app, reconecta e para sem deixar conexão', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir); t.after(() => inspector.close());
  const recorded = [], logs = [], pages = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record: events => recorded.push(...events), log: message => logs.push(message), onPage: attached => pages.push(attached), pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.deepEqual(inspector.seen.filter(name => name.endsWith('.enable')), ['Console.enable', 'Network.enable']);
  assert.ok(recorded.some(event => event.kind === 'console' && event.text === 'falhou no iPhone'));
  const http = recorded.find(event => event.kind === 'http');
  assert.equal(http.url, 'https://api/x?t=1'); assert.equal(http.requestHeaders.Cookie, 'sid=1'); assert.equal(http.responseHeaders['Set-Cookie'], 'sid=2');
  assert.equal(http.requestBody.body, 'a=1'); assert.equal(http.responseBody.body, '{"ok":true}');
  inspector.drop();
  const before = inspector.seen.filter(name => name === 'Network.enable').length;
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.ok(inspector.seen.filter(name => name === 'Network.enable').length > before, 'reconectou');
  assert.ok(logs.some(message => /caiu e voltou/.test(message)));
  assert.ok(!pages.includes(false), 'a conexão com o inspetor que cai não é a página do app que parou');
  await observer.stop();
});

test('a página do app que morre (o alvo em uso some) avisa que perdeu a página e, quando um alvo novo chega, que voltou; navegar não conta como perda', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir); t.after(() => inspector.close());
  const pages = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, onPage: attached => pages.push(attached), pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.deepEqual(pages, [true]);
  inspector.emit({ method: 'Target.didCommitProvisionalTarget', params: { oldTargetId: 'page-1', newTargetId: 'page-2' } });
  inspector.emit({ method: 'Target.targetDestroyed', params: { targetId: 'page-1' } });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(pages, [true, true], 'o alvo antigo some depois da navegação confirmar o novo: a página segue');
  inspector.emit({ method: 'Target.targetDestroyed', params: { targetId: 'page-2' } });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(pages, [true, true, false]);
  inspector.emit({ method: 'Target.targetCreated', params: { targetInfo: { targetId: 'page-3', type: 'page' } } });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(pages, [true, true, false, true]);
  await observer.stop();
});

test('app reaberto: o console volta assim que a página existe, sem esperar o ritmo da busca nem o prazo dos aparelhos antigos', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let ready = true;
  const inspector = await fakeInspector(dir, { withPage: () => ready }); t.after(() => inspector.close());
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, pollMs: 3000, settleMs: 3000 });
  t.after(() => observer.stop());
  const attached = async (other, limit) => { const from = Date.now(); while ((!observer.page() || observer.page() === other) && Date.now() - from < limit) await new Promise(resolve => setTimeout(resolve, 10)); return observer.page(); };
  const first = await attached(undefined, 1500);
  assert.ok(first, 'a página que já se apresentou não espera o prazo inteiro');
  ready = false; inspector.drop();
  setTimeout(() => { ready = true; }, 300);
  const second = await attached(first, 1500);
  assert.ok(second && second !== first, 'a página que aparece um instante depois é achada na mesma busca');
});

test('app fechado e aberto de novo: a mesma conexão grava a nova abertura, com uma identidade só, e outro app que fecha não interrompe nada', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir); t.after(() => inspector.close());
  const logs = []; let opened = 0;
  const observer = startIosObserver({ openSocket: async () => { opened++; return net.createConnection(inspector.file); }, bundleId: 'br.com.app', record() {}, log: message => logs.push(message), pollMs: 3000, settleMs: 3000 });
  t.after(() => observer.stop());
  const until = async (done, limit = 1500) => { for (const end = Date.now() + limit; !done() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 10)); return done(); };
  const app = { WIRApplicationIdentifierKey: 'PID:1', WIRApplicationBundleIdentifierKey: 'br.com.app' };
  assert.ok(await until(() => observer.page()));
  const first = observer.page();
  inspector.tell('_rpc_applicationDisconnected:', { WIRApplicationIdentifierKey: 'PID:7' });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(observer.page(), first, 'outro app que fecha não é o da sessão');
  inspector.tell('_rpc_applicationDisconnected:', app);
  assert.ok(await until(() => !observer.page()), 'app fechado não tem página');
  inspector.tell('_rpc_applicationConnected:', app);
  assert.ok(await until(() => observer.page() && observer.page() !== first), 'a nova abertura é gravada');
  assert.equal(opened, 1, 'a conexão com o inspetor é a mesma');
  assert.equal(inspector.seen.filter(name => name === '_rpc_reportIdentifier:').length, 1);
  assert.match(logs.at(-1), /reiniciou/);
});

test('sem página inspecionável avisa uma vez e começa sozinho quando a página aparece', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { withPage: false }); t.after(() => inspector.close());
  const reasons = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, onUnavailable: reason => { reasons.push(reason); }, pollMs: 30, settleMs: 50 });
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.deepEqual(reasons, ['no-page'], 'app listado sem página: a tela ainda não carregou, não é o Inspetor Web desligado');
  await observer.stop();
});

test('quando o inspetor não abre a conexão, o motivo é transporte, e quando muda o motivo é dito de novo', async () => {
  const reasons = [];
  const observer = startIosObserver({ openSocket: async () => { throw new Error('INSPECTOR_UNAVAILABLE'); }, bundleId: 'br.com.app', record() {}, onUnavailable: reason => { reasons.push(reason); }, pollMs: 20 });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(reasons, ['transport']);
  await observer.stop();
});

test('iPhone fora do cabo (só por Wi-Fi): o motivo é cable, não "confira se está desbloqueado"', async () => {
  const reasons = [];
  const observer = startIosObserver({ openSocket: async () => { throw new Error('DEVICE_NOT_CONNECTED'); }, bundleId: 'br.com.app', record() {}, onUnavailable: reason => { reasons.push(reason); }, pollMs: 20 });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(reasons, ['cable']);
  await observer.stop();
});

test('inspetor que não lista o app (Web Inspector desligado ou app fechado) é o único motivo no-app', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { bundleKey: 'com.apple.mobilesafari' }); t.after(() => inspector.close());
  const reasons = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, onUnavailable: reason => { reasons.push(reason); }, pollMs: 20, settleMs: 50, findTries: 3 });
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.deepEqual(reasons, ['no-app']);
  await observer.stop();
});

test('no Simulator o app vem como process-<nome>: usa o único que não é da Apple', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { bundleKey: 'process-Minha Loja', extraApps: { 'PID:9': { WIRApplicationIdentifierKey: 'PID:9', WIRApplicationBundleIdentifierKey: 'process-com.apple.WebKit.WebContent' } } });
  t.after(() => inspector.close());
  const recorded = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'com.exemplo.loja', record: events => recorded.push(...events), pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.ok(recorded.some(event => event.kind === 'console' && event.text === 'falhou no iPhone'));
  await observer.stop();
});

test('no Simulator com dois apps que não são da Apple e nenhum com o bundle da sessão, não escolhe um qualquer', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { bundleKey: 'process-Outro App', extraApps: { 'PID:9': { WIRApplicationIdentifierKey: 'PID:9', WIRApplicationBundleIdentifierKey: 'process-Mais Um' } } });
  t.after(() => inspector.close());
  const recorded = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'com.exemplo.loja', record: events => recorded.push(...events), pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.equal(recorded.length, 0);
  await observer.stop();
});

test('com o app da sessão fechado, outro app aberto no Simulador nunca é gravado no lugar dele', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { bundleKey: 'com.exemplo.outro' });
  t.after(() => inspector.close());
  const recorded = [];
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'com.exemplo.loja', appPid: async () => undefined, record: events => recorded.push(...events), pollMs: 30, settleMs: 100 });
  t.after(() => observer.stop());
  await new Promise(resolve => setTimeout(resolve, 900));
  assert.equal(recorded.length, 0);
  assert.equal(observer.page(), undefined);
});

test('no Simulator com um serviço da Apple sem identificador ao lado, o processo diz qual é o app; o do serviço nunca é usado', async t => {
  const service = { 'PID:9': { WIRApplicationIdentifierKey: 'PID:9', WIRApplicationBundleIdentifierKey: 'process-PromotedContentJetService' } };
  for (const [pid, expected] of [['1', true], ['77', false]]) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
    const inspector = await fakeInspector(dir, { bundleKey: 'process-Minha Loja', extraApps: service });
    t.after(() => inspector.close());
    const recorded = []; let asked = 0;
    const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'com.exemplo.loja', appPid: async () => { asked += 1; return pid; }, record: events => recorded.push(...events), pollMs: 30, settleMs: 100 });
    await new Promise(resolve => setTimeout(resolve, 900));
    assert.equal(recorded.some(event => event.kind === 'console' && event.text === 'falhou no iPhone'), expected);
    assert.equal(asked, 1, 'pergunta uma vez enquanto a lista não muda');
    await observer.stop();
  }
});

test('cancelar pelo sinal externo fecha o canal do inspetor sem esperar o fim do ciclo', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir); t.after(() => inspector.close());
  const outside = new AbortController();
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, signal: outside.signal, pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(inspector.open(), 1);
  outside.abort();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(inspector.open(), 0);
  await observer.stop();
});

test('app com várias páginas (abas do Safari): inspeciona a mais nova, a última da lista, e não a primeira que ficou para trás', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { pageIds: [1, 12, 13] }); t.after(() => inspector.close());
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record: () => {}, pollMs: 30, settleMs: 100 });
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.deepEqual(inspector.seen.filter(name => name.startsWith('page:')), ['page:13']);
  await observer.stop();
});

test('sem inspetor a busca recua até 2x o ritmo base e volta ao base quando o que se encontra muda', async () => {
  const calls = []; let mode = 'cable';
  const openSocket = async () => { calls.push({ at: Date.now(), mode }); throw new Error(mode === 'cable' ? 'DEVICE_NOT_CONNECTED' : 'outro'); };
  const observer = startIosObserver({ openSocket, bundleId: 'br.com.app', record() {}, pollMs: 60 });
  await new Promise(resolve => setTimeout(resolve, 500));
  mode = 'transport';
  await new Promise(resolve => setTimeout(resolve, 300));
  await observer.stop();
  const gaps = calls.slice(1).map((call, index) => call.at - calls[index].at);
  assert.ok(Math.max(...gaps) < 60 * 2 + 40, `o recuo passou de 2x: ${gaps.join(', ')}`);
  const first = calls.findIndex(call => call.mode === 'transport');
  assert.ok(first > 0 && calls[first + 1].at - calls[first].at < 60 + 35, 'depois da mudança volta ao ritmo base');
});

test('comando sem resposta falha sozinho em CDP_TIMEOUT: com o canal vivo a conexão fica; com o canal mudo ela cai e volta sozinha', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir, { silent: ['Runtime.evaluate'] }); t.after(() => inspector.close());
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record() {}, pollMs: 30, settleMs: 50, commandTimeoutMs: 200 });
  t.after(() => observer.stop());
  const attached = async () => { for (let tries = 0; !observer.page() && tries < 100; tries++) await new Promise(resolve => setTimeout(resolve, 20)); return observer.page(); };
  const live = await attached();
  const chatter = setInterval(() => inspector.emit({ method: 'Target.dispatchMessageFromTarget', params: { targetId: 'page-1', message: JSON.stringify({ method: 'Console.messageAdded', params: { message: { level: 'log', text: 'vivo' } } }) } }), 50);
  const started = Date.now();
  await assert.rejects(live.command('Runtime.evaluate', { expression: '1' }), { code: 'CDP_TIMEOUT' });
  clearInterval(chatter);
  assert.ok(Date.now() - started < 1000);
  assert.equal(observer.page(), live, 'canal que segue falando não é derrubado');
  assert.deepEqual(await live.command('Runtime.callFunctionOn', {}), {});
  await assert.rejects(live.command('Runtime.evaluate', { expression: '1' }), { code: 'CDP_TIMEOUT' });
  for (let tries = 0; observer.page() === live && tries < 100; tries++) await new Promise(resolve => setTimeout(resolve, 20));
  const again = await attached();
  assert.notEqual(again, live, 'canal mudo cai e reconecta sozinho');
  assert.deepEqual(await again.command('Runtime.callFunctionOn', {}), {});
});
