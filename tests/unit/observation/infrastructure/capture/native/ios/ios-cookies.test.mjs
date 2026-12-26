import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { decodeBinary, encodeBinary } from '../../../../../../../src/shared/text/plain/plist.mjs';
import { startIosObserver } from '../../../../../../../src/contexts/observation/infrastructure/capture/native/ios/ios-inspector.mjs';
import { createInspector } from '../../../../../../../src/contexts/observation/application/inspector/hub/inspector.mjs';
import { NO_HTTPONLY } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';

const frame = (selector, argument) => { const body = encodeBinary({ __selector: selector, __argument: argument }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); return Buffer.concat([head, body]); };
const JAR = [{ name: 'sid', value: 'abc', domain: 'app.local', path: '/', httpOnly: true, secure: true, session: true, expires: 0 }, { name: 'tema', value: 'escuro', domain: 'app.local', path: '/', httpOnly: false, secure: false, session: false, expires: 1900000000000 }];

/** A Web Inspector socket with one app and one page that answers Page.getCookies with a jar that has an HttpOnly cookie. */
async function fakeInspector(directory) {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let pending = Buffer.alloc(0);
    const toApp = message => socket.write(frame('_rpc_applicationSentData:', { WIRApplicationIdentifierKey: 'PID:1', WIRMessageDataKey: Buffer.from(JSON.stringify(message)) }));
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
        const length = pending.readUInt32BE(0), message = decodeBinary(pending.subarray(4, 4 + length)); pending = pending.subarray(4 + length);
        if (message.__selector === '_rpc_getConnectedApplications:') socket.write(frame('_rpc_reportConnectedApplicationList:', { WIRApplicationDictionaryKey: { 'PID:1': { WIRApplicationIdentifierKey: 'PID:1', WIRApplicationBundleIdentifierKey: 'br.com.app' } } }));
        else if (message.__selector === '_rpc_forwardGetListing:') socket.write(frame('_rpc_applicationSentListing:', { WIRApplicationIdentifierKey: 'PID:1', WIRListingKey: { 1: { WIRPageIdentifierKey: 1, WIRTypeKey: 'WIRTypeWebPage' } } }));
        else if (message.__selector === '_rpc_forwardSocketSetup:') toApp({ method: 'Target.targetCreated', params: { targetInfo: { targetId: 'page-1', type: 'page' } } });
        else if (message.__selector === '_rpc_forwardSocketData:') {
          const request = JSON.parse(JSON.parse(Buffer.from(message.__argument.WIRSocketDataKey).toString()).params.message);
          toApp({ method: 'Target.dispatchMessageFromTarget', params: { targetId: 'page-1', message: JSON.stringify({ id: request.id, result: request.method === 'Page.getCookies' ? { cookies: JAR } : {} }) } });
        }
      }
    });
  });
  const file = path.join(directory, 'inspector.socket');
  await new Promise(resolve => server.listen(file, resolve));
  return { file, close: () => { for (const socket of sockets) socket.destroy(); server.close(); } };
}

const agentPage = items => ({ command: async (_method, { expression }) => ({ result: { value: expression === 'location.origin' ? 'https://app.local' : expression === 'location.href' ? 'https://app.local/' : items } }), subscribe: () => () => {} });
const inspectorOf = webkitOf => createInspector({ hub: {}, linkOf: async () => ({ link: agentPage([{ name: 'tema', value: 'escuro' }, { name: 'so-js', value: '1' }]), via: 'agent' }), databasesOf: async () => undefined, openCopy: async () => ({}), webkitOf });

test('com o Web Inspector ligado, os cookies HttpOnly entram na lista junto com os que o JavaScript da página enxerga', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wir-cookies-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const inspector = await fakeInspector(dir); t.after(() => inspector.close());
  const observer = startIosObserver({ openSocket: async () => net.createConnection(inspector.file), bundleId: 'br.com.app', record: () => {}, pollMs: 30, settleMs: 100 });
  t.after(() => observer.stop());
  for (let waited = 0; !observer.page() && waited < 50; waited++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(observer.page(), 'a página do app ligou');
  const answer = await inspectorOf(() => observer.page()).storage({ sessionId: 's', kind: 'cookies' });
  assert.deepEqual(answer.items.map(item => [item.name, item.httpOnly ?? null]), [['sid', true], ['tema', false], ['so-js', null]]);
  assert.equal(answer.items[0].expires, -1, 'cookie de sessão fica sem validade, como no protocolo do navegador');
  assert.equal(answer.items[1].expires, 1900000000, 'a validade passa de milissegundos para segundos');
  assert.equal(answer.note, undefined, 'com a lista completa não há aviso');
});

test('sem o Web Inspector (iPhone fora do cabo) ou se ele não responde, ficam os cookies do JavaScript da página e o aviso com o que fazer', async () => {
  for (const webkitOf of [() => undefined, () => ({ command: async () => { throw new Error('CDP_DISCONNECTED'); }, subscribe: () => () => {} })]) {
    const answer = await inspectorOf(webkitOf).storage({ sessionId: 's', kind: 'cookies' });
    assert.deepEqual(answer.items.map(item => item.name), ['tema', 'so-js']);
    assert.equal(answer.note, NO_HTTPONLY);
  }
});
