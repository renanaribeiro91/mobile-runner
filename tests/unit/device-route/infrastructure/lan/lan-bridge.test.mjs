import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createLanBridge } from '../../../../../src/contexts/device-route/infrastructure/lan/lan-bridge.mjs';
import { handleLanConnect } from '../../../../../electron/sharing/lan-relay.mjs';

/** The core and main talking as utilityProcess does: each side's postMessage lands in the other's handler. */
function wire() {
  const core = { postMessage: message => setImmediate(() => bridge.receive(message)) };
  const bridge = createLanBridge({ postMessage: message => setImmediate(() => handleLanConnect(message, { core })) });
  return bridge;
}

const echoServer = async t => {
  const server = net.createServer(socket => socket.pipe(socket));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return server.address().port;
};

test('o núcleo conecta no aparelho pelo processo principal e conversa nos dois sentidos', async t => {
  const port = await echoServer(t);
  const socket = await wire().connect('127.0.0.1', port, 2000);
  t.after(() => socket.destroy());
  const echoed = await new Promise(resolve => { socket.once('data', data => resolve(data.toString())); socket.write('tela'); });
  assert.equal(echoed, 'tela');
});

test('a falha do principal volta com o código do sistema, para o núcleo distinguir sem rota de recusado', async t => {
  const closed = await echoServer(t);
  const free = await new Promise(resolve => { const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); }); });
  assert.ok(closed);
  await assert.rejects(wire().connect('127.0.0.1', free, 2000), { code: 'ECONNREFUSED' });
});

test('o principal só aceita endereço IP e porta válida', async () => {
  const answers = [];
  const core = { postMessage: message => answers.push(message) };
  assert.equal(handleLanConnect({ id: 'a', channel: 'lan.connect', payload: { host: 'exemplo.com', port: 80 } }, { core }), true);
  assert.equal(handleLanConnect({ id: 'b', channel: 'lan.connect', payload: { host: '192.168.0.5', port: 70000 } }, { core }), true);
  assert.deepEqual(answers.map(answer => [answer.id, answer.ok, answer.error?.code]), [['a', false, 'EINVAL'], ['b', false, 'EINVAL']]);
  assert.equal(handleLanConnect({ id: 'c', channel: 'web.command' }, { core }), false);
});

test('quem ouve os celulares na rede é o principal, e o núcleo recebe o que ele ouviu; sem resposta, nenhum', async () => {
  const heard = { connect: [{ name: 'adb-A', address: '10.0.0.7:41000' }], pairing: [] };
  const through = hear => { const core = { postMessage: message => setImmediate(() => bridge.receive(message)) }; const bridge = createLanBridge({ postMessage: message => setImmediate(() => handleLanConnect(message, { core, hear })) }); return bridge.hear(); };
  assert.deepEqual(await through(async () => heard), heard);
  assert.deepEqual(await through(async () => { throw new Error('rede'); }), { connect: [], pairing: [] });
});
