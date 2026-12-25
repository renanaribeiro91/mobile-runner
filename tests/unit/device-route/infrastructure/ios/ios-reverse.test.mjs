import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createIosReverse } from '../../../../../src/contexts/device-route/infrastructure/ios/ios-reverse.mjs';

const TOKEN = 'a'.repeat(64);

/**
 * The phone side in JavaScript, with the protocol of wda-relay.m: pool connections say `MRR1 <token> <port>`, get `R`, and get `C` when an app connects
 * to the phone's listener of that port. Here the phone's "127.0.0.1:<port>" is an ephemeral listener (`appPort(port)`), because phone and Mac share this machine.
 */
async function fakePhone({ refusePort } = {}) {
  const idle = new Map(), waiting = new Map(), listeners = new Map(), pool = new Set();
  const match = port => {
    while ((idle.get(port) ?? []).length && (waiting.get(port) ?? []).length) {
      const conn = idle.get(port).shift(), app = waiting.get(port).shift();
      conn.removeAllListeners('data');
      conn.write('C'); app.pipe(conn); conn.pipe(app);
      app.on('close', () => conn.destroy()); conn.on('close', () => app.destroy());
    }
  };
  const listen = async port => {
    if (listeners.has(port)) return;
    const server = net.createServer(app => { (waiting.get(port) ?? waiting.set(port, []).get(port)).push(app); app.on('error', () => {}); match(port); });
    listeners.set(port, server);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  };
  const relay = net.createServer(conn => {
    pool.add(conn); conn.on('close', () => pool.delete(conn)); conn.on('error', () => {});
    let line = '';
    conn.on('data', async chunk => {
      line += chunk.toString();
      if (!line.includes('\n')) return;
      conn.removeAllListeners('data');
      const [magic, token, raw] = line.trim().split(' ');
      const port = Number(raw);
      if (magic !== 'MRR1' || token !== TOKEN || port === refusePort) { conn.end('E'); return; }
      await listen(port);
      conn.write('R');
      (idle.get(port) ?? idle.set(port, []).get(port)).push(conn);
      conn.on('data', () => conn.destroy());
      conn.on('close', () => { const list = idle.get(port) ?? []; if (list.includes(conn)) list.splice(list.indexOf(conn), 1); });
      match(port);
    });
  });
  await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
  return {
    open: () => new Promise((resolve, reject) => { const socket = net.connect(relay.address().port, '127.0.0.1', () => resolve(socket)); socket.once('error', reject); }),
    appPort: port => listeners.get(port).address().port,
    idleCount: port => (idle.get(port) ?? []).length,
    /** The network under the tunnel changed: every pool connection drops at once. */
    dropAll: () => { for (const conn of pool) conn.destroy(); },
    close: async () => { for (const conn of pool) conn.destroy(); for (const server of [relay, ...listeners.values()]) await new Promise(resolve => server.close(resolve)); },
  };
}

async function echoServer() {
  const server = net.createServer(socket => socket.pipe(socket));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

async function roundTrip(port, text) {
  const socket = net.connect(port, '127.0.0.1');
  await once(socket, 'connect');
  socket.write(text);
  const [data] = await once(socket, 'data');
  socket.destroy();
  return data.toString();
}

const until = async condition => { while (!condition()) await new Promise(resolve => setImmediate(resolve)); };

test('o app no iPhone abre 127.0.0.1:<porta> do aparelho e chega à mesma porta do Mac por uma conexão que o Mac abriu', async () => {
  const phone = await fakePhone(), mac = await echoServer();
  const reverse = createIosReverse({ open: phone.open, token: () => TOKEN, connect: () => net.connect(mac.port, '127.0.0.1'), idle: 2 });
  const undo = await reverse.add(14200);
  assert.equal(await roundTrip(phone.appPort(14200), 'olá'), 'olá');
  // Several at once (a page opens many): each one used is replaced, none waits forever.
  const answers = await Promise.all([1, 2, 3, 4, 5].map(index => roundTrip(phone.appPort(14200), `pedido ${index}`)));
  assert.deepEqual(answers, [1, 2, 3, 4, 5].map(index => `pedido ${index}`));
  await until(() => phone.idleCount(14200) === 2);
  await undo();
  await until(() => phone.idleCount(14200) === 0);
  assert.deepEqual(reverse.ports(), []);
  await phone.close(); await mac.close();
});

test('a rede embaixo do túnel muda no meio da sessão (VPN liga ou desliga): o túnel se refaz sozinho e o app volta a chegar ao Mac', async () => {
  const phone = await fakePhone(), mac = await echoServer();
  const states = [];
  const reverse = createIosReverse({ open: phone.open, token: () => TOKEN, connect: () => net.connect(mac.port, '127.0.0.1'), idle: 2, retryMs: 1, onState: state => states.push(state) });
  await reverse.add(14200);
  phone.dropAll();
  await until(() => phone.idleCount(14200) === 2);
  await until(() => states.at(-1) === 'up');
  assert.deepEqual(states, ['down', 'up'], 'a sessão ouve que o túnel caiu e que voltou, uma vez cada');
  assert.equal(await roundTrip(phone.appPort(14200), 'de volta'), 'de volta');
  await reverse.close(); await phone.close(); await mac.close();
});

test('a porta que o iPhone ainda não libera, ou uma queda bem na abertura, é tentada de novo e abre', async () => {
  const phone = await fakePhone();
  let opened = 0;
  const reverse = createIosReverse({ open: async () => { if (++opened < 4) throw new Error('DEVICE_NOT_CONNECTED'); return phone.open(); }, token: () => TOKEN, idle: 1, retryMs: 1 });
  await reverse.add(14200);
  assert.deepEqual(reverse.ports(), [14200]);
  await reverse.close(); await phone.close();
});

test('o túnel que não abre diz por quê, e a sessão pode escolher outro caminho', async () => {
  const phone = await fakePhone({ refusePort: 9 });
  const refused = createIosReverse({ open: phone.open, token: () => TOKEN, idle: 1, openMs: 0 });
  await assert.rejects(refused.add(9), error => error.code === 'IOS_REVERSE_FAILED' && /recusou a porta 9/.test(error.details.reason));
  assert.deepEqual(refused.ports(), []);
  const wrongToken = createIosReverse({ open: phone.open, token: () => 'b'.repeat(64), idle: 1, openMs: 0 });
  await assert.rejects(wrongToken.add(14200), error => error.code === 'IOS_REVERSE_FAILED');
  const unreachable = createIosReverse({ open: async () => { throw new Error('DEVICE_NOT_CONNECTED'); }, token: () => TOKEN, idle: 1, openMs: 0 });
  await assert.rejects(unreachable.add(14200), error => error.code === 'IOS_REVERSE_FAILED' && /DEVICE_NOT_CONNECTED/.test(error.details.reason));
  await phone.close();
});

test('a sessão que para enquanto a porta ainda abre ouve que ela não abriu, em vez de esperar para sempre', async () => {
  const reverse = createIosReverse({ open: () => new Promise(() => {}), token: () => TOKEN, idle: 1 });
  const adding = reverse.add(14200);
  await reverse.close();
  await assert.rejects(Promise.race([adding, new Promise(resolve => setTimeout(resolve, 2000, 'sem resposta').unref())]), error => error.code === 'IOS_REVERSE_FAILED');
});

test('dois pedidos da mesma porta só respondem quando o aparelho escuta', async () => {
  const phone = await fakePhone();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const reverse = createIosReverse({ open: async () => { await gate; return phone.open(); }, token: () => TOKEN, idle: 1 });
  let early = false;
  const first = reverse.add(14200), second = reverse.add(14200).then(undo => { early = true; return undo; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(early, false);
  release();
  await Promise.all([first, second]);
  assert.equal(phone.appPort(14200) > 0, true);
  await reverse.close(); await phone.close();
});
