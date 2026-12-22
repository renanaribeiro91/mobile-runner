import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { currentDnsServers, startDnsFallback } from '../../src/contexts/device-route/infrastructure/dns-fallback.mjs';

const asked = Buffer.concat([Buffer.from('000101000001000000000000', 'hex'), Buffer.from([4, 116, 101, 115, 116, 0, 0, 1, 0, 1])]);
const reply = (rcode, answers) => {
  const head = Buffer.from(asked.subarray(0, 12));
  head[2] = 0x81; head[3] = 0x80 | rcode; head.writeUInt16BE(answers, 6);
  return Buffer.concat([head, asked.subarray(12)]);
};
const udpServer = async answer => {
  const socket = dgram.createSocket('udp4');
  let hits = 0;
  socket.on('message', (_, remote) => { hits += 1; if (answer) socket.send(answer, remote.port, remote.address); });
  await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve));
  return { socket, port: socket.address().port, hits: () => hits };
};
const ask = port => new Promise(resolve => {
  const client = dgram.createSocket('udp4');
  const timer = setTimeout(() => { client.close(); resolve(null); }, 1500);
  client.once('message', answer => { clearTimeout(timer); client.close(); resolve(answer); });
  client.send(asked, port, '127.0.0.1');
});
async function run(t, systemAnswer, publicAnswer) {
  const system = await udpServer(systemAnswer), publicServer = await udpServer(publicAnswer);
  const first = await startDnsFallback({ dohServers: [], system: ['127.0.0.1'], publicServers: [], port: 0, address: '127.0.0.1', timeoutMs: 400, upstreamPort: system.port });
  t.after(async () => { system.socket.close(); publicServer.socket.close(); await first.stop(); });
  return { system, publicServer, first };
}

test('resposta normal do DNS do sistema passa sem consultar nada público', async t => {
  const { system, first } = await run(t, reply(0, 1), reply(0, 1));
  const answer = await ask(first.port);
  assert.equal(answer[3] & 0x0f, 0);
  assert.equal(system.hits(), 1);
});

test('NXDOMAIN do sistema sem resolvedor público que responda continua NXDOMAIN', async t => {
  const { first } = await run(t, reply(3, 0), null);
  const answer = await ask(first.port);
  assert.equal(answer[3] & 0x0f, 3);
});

test('timeout do sistema não vai ao público: não há resposta', async t => {
  const { first } = await run(t, null, reply(0, 1));
  assert.equal(await ask(first.port), null);
});

test('SERVFAIL do sistema é repassado como está', async t => {
  const { first } = await run(t, reply(2, 0), reply(0, 1));
  assert.equal((await ask(first.port))[3] & 0x0f, 2);
});

test('NXDOMAIN do sistema com resposta pública válida devolve a resposta pública', async t => {
  // system and public share the same upstream port here, so the one server answers NXDOMAIN first and a real answer after.
  const socket = dgram.createSocket('udp4');
  let calls = 0;
  socket.on('message', (_, remote) => { calls += 1; socket.send(calls === 1 ? reply(3, 0) : reply(0, 1), remote.port, remote.address); });
  await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve));
  const dnsFallback = await startDnsFallback({ dohServers: [], system: ['127.0.0.1'], publicServers: ['127.0.0.1'], port: 0, address: '127.0.0.1', timeoutMs: 400, upstreamPort: socket.address().port });
  t.after(async () => { socket.close(); await dnsFallback.stop(); });
  const answer = await ask(dnsFallback.port);
  assert.equal(answer[3] & 0x0f, 0);
  assert.equal(answer.readUInt16BE(6), 1);
  assert.equal(calls, 2);
});

test('pacote curto e resposta com outro id de transação não derrubam nem enganam o resolvedor', async t => {
  const upstream = dgram.createSocket('udp4');
  upstream.on('message', (_query, remote) => { const wrong = Buffer.from(reply(0, 1)); wrong[0] ^= 0xff; upstream.send(wrong, remote.port, remote.address); });
  await new Promise(resolve => upstream.bind(0, '127.0.0.1', resolve));
  const dnsFallback = await startDnsFallback({ dohServers: [], system: ['127.0.0.1'], publicServers: [], port: 0, address: '127.0.0.1', timeoutMs: 300, upstreamPort: upstream.address().port });
  t.after(async () => { upstream.close(); await dnsFallback.stop(); });
  const short = dgram.createSocket('udp4');
  short.send(Buffer.from([1, 2, 3]), dnsFallback.port, '127.0.0.1', () => short.close());
  assert.equal(await ask(dnsFallback.port), null);
  await dnsFallback.stop();
});

import { splitServer } from '../../src/contexts/device-route/infrastructure/dns-fallback.mjs';
test('servidor do sistema com porta ou IPv6 entre colchetes é separado em endereço e porta', () => {
  assert.deepEqual(splitServer('10.0.0.1', 53), { host: '10.0.0.1', port: 53 });
  assert.deepEqual(splitServer('10.0.0.1:5353', 53), { host: '10.0.0.1', port: 5353 });
  assert.deepEqual(splitServer('[fe80::1]:5353', 53), { host: 'fe80::1', port: 5353 });
  assert.deepEqual(splitServer('[fe80::1]', 53), { host: 'fe80::1', port: 53 });
  assert.deepEqual(splitServer('fe80::1', 53), { host: 'fe80::1', port: 53 });
});
test('servidor com porta própria é consultado nessa porta', async t => {
  const system = await udpServer(reply(0, 1));
  const fallback = await startDnsFallback({ dohServers: [], system: [`127.0.0.1:${system.port}`], publicServers: [], port: 0, address: '127.0.0.1', timeoutMs: 400, upstreamPort: 9 });
  t.after(async () => { system.socket.close(); await fallback.stop(); });
  assert.equal((await ask(fallback.port))?.[3] & 0x0f, 0);
});

import { firstAddress, questionFor } from '../../src/contexts/device-route/infrastructure/dns-fallback.mjs';
test('endereço público: pula a pergunta e o CNAME e devolve o primeiro IPv4', () => {
  const question = questionFor('app.exemplo.com.br');
  const head = Buffer.from(question.subarray(0, 12)); head[3] = 0x80; head.writeUInt16BE(2, 6);
  const cname = Buffer.concat([Buffer.from([0xc0, 12, 0, 5, 0, 1, 0, 0, 0, 60, 0, 4]), Buffer.from([1, 120, 0xc0, 12])]);
  const a = Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 23, 50, 1, 9]);
  assert.equal(firstAddress(Buffer.concat([head, question.subarray(12), cname, a])), '23.50.1.9');
  assert.equal(firstAddress(question), undefined);
});

test('VPN liga ou desliga no meio da sessão: o DNS do emulador pergunta aos servidores do sistema de agora, não aos do início', async t => {
  const before = await udpServer(null), after = await udpServer(reply(0, 1));
  let servers = [`127.0.0.1:${before.port}`];
  const dnsOfEmulator = await startDnsFallback({ dohServers: [], system: async () => servers, publicServers: [], port: 0, address: '127.0.0.1', timeoutMs: 200 });
  t.after(async () => { before.socket.close(); after.socket.close(); await dnsOfEmulator.stop(); });
  assert.equal(await ask(dnsOfEmulator.port), null, 'o servidor da VPN que sumiu não responde');
  servers = [`127.0.0.1:${after.port}`];
  assert.equal((await ask(dnsOfEmulator.port))[3] & 0x0f, 0);
  assert.equal(after.hits(), 1);
  assert.deepEqual(await currentDnsServers({ read: async () => '# macOS\nnameserver 10.0.0.53\nnameserver 192.168.0.1\n' }), ['10.0.0.53', '192.168.0.1']);
  assert.deepEqual(await currentDnsServers({ read: async () => { throw new Error('ENOENT'); }, fallback: () => ['8.8.8.8'] }), ['8.8.8.8']);
});
