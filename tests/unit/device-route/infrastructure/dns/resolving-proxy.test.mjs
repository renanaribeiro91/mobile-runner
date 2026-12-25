import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { resolveHost, startResolvingProxy } from '../../../../../src/contexts/device-route/infrastructure/dns/resolving-proxy.mjs';

const notFound = () => Promise.reject(Object.assign(new Error('x'), { code: 'ENOTFOUND' }));

test('nome que o sistema conhece não consulta o público', async () => {
  assert.equal(await resolveHost('a.test', { system: async () => '10.0.0.1', publicLookup: async () => assert.fail('público') }), '10.0.0.1');
});
test('ENOTFOUND do sistema usa o endereço público; outro erro do sistema não', async () => {
  assert.equal(await resolveHost('a.test', { system: notFound, publicLookup: async () => '2.16.169.15' }), '2.16.169.15');
  await assert.rejects(resolveHost('a.test', { system: () => Promise.reject(Object.assign(new Error('t'), { code: 'ETIMEOUT' })), publicLookup: async () => '2.16.169.15' }), { code: 'ETIMEOUT' });
  await assert.rejects(resolveHost('a.test', { system: notFound, publicLookup: async () => undefined }), { code: 'ENOTFOUND' });
});
test('o túnel CONNECT leva os bytes ao endereço resolvido', async t => {
  const echo = net.createServer(socket => socket.on('data', data => socket.write(data)));
  await new Promise(resolve => echo.listen(0, '127.0.0.1', resolve));
  const proxy = await startResolvingProxy({ system: notFound, publicLookup: async () => '127.0.0.1' });
  t.after(async () => { echo.close(); await proxy.stop(); });
  const client = net.connect(proxy.port, '127.0.0.1');
  client.write(`CONNECT interno.exemplo:${echo.address().port} HTTP/1.1\r\nHost: x\r\n\r\n`);
  const answer = await new Promise(resolve => { let text = ''; client.on('data', data => { text += data.toString(); if (text.includes('\r\n\r\n') && !text.includes('ola')) client.write('ola'); if (text.includes('ola')) resolve(text); }); });
  client.destroy();
  assert.match(answer, /200 Connection Established/);
  assert.match(answer, /ola$/);
});

test('parar o proxy com um túnel aberto encerra tudo, sem travar', async () => {
  const echo = net.createServer(socket => socket.on('data', data => socket.write(data)));
  await new Promise(resolve => echo.listen(0, '127.0.0.1', resolve));
  const proxy = await startResolvingProxy({ system: async () => '127.0.0.1' });
  const client = net.connect(proxy.port, '127.0.0.1');
  client.on('error', () => {});
  client.write(`CONNECT interno.exemplo:${echo.address().port} HTTP/1.1\r\n\r\n`);
  await new Promise(resolve => client.once('data', resolve));
  const closed = new Promise(resolve => client.once('close', resolve));
  await Promise.race([proxy.stop(), new Promise((_, reject) => setTimeout(() => reject(new Error('stop travou')), 2000))]);
  await closed;
  echo.close();
});

test('destino que recusa a conexão recebe 502, não uma conexão cortada', async t => {
  const proxy = await startResolvingProxy({ system: async () => '127.0.0.1', connectMs: 100 });
  const blackhole = net.createServer(() => {});
  await new Promise(resolve => blackhole.listen(0, '127.0.0.1', resolve));
  const { port } = blackhole.address();
  await new Promise(resolve => blackhole.close(resolve));
  t.after(() => proxy.stop());
  const client = net.connect(proxy.port, '127.0.0.1');
  client.write(`CONNECT interno.exemplo:${port} HTTP/1.1\r\n\r\n`);
  const text = await new Promise(resolve => { let received = ''; client.on('data', data => { received += data; }); client.on('close', () => resolve(received)); });
  assert.match(text, /502 Bad Gateway/);
});

test('destino que não responde recebe 502 ao passar do limite de conexão', async t => {
  const proxy = await startResolvingProxy({ system: async () => '10.255.255.1', connectMs: 100 });
  t.after(() => proxy.stop());
  const client = net.connect(proxy.port, '127.0.0.1');
  client.write('CONNECT interno.exemplo:9 HTTP/1.1\r\n\r\n');
  const text = await new Promise(resolve => { let received = ''; client.on('data', data => { received += data; }); client.on('close', () => resolve(received)); });
  assert.match(text, /502 Bad Gateway/);
});
