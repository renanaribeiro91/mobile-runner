import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { readFile } from 'node:fs/promises';
import { localHostnameOf, openDeviceStream, openNetworkPort, tunnelAddressOf } from '../../../../../../src/contexts/devices/infrastructure/connection/network/device-network.mjs';

const wifiPhone = async () => JSON.parse(await readFile(new URL('../../../../../fixtures/devicectl/list-devices-wifi.json', import.meta.url), 'utf8')).result.devices[0];
const loopback = async () => ({ resolve: async () => [{ address: '127.0.0.1', family: 4 }] });

test('o nome Bonjour sai do hostname que o devicectl dá a um iPhone só por Wi-Fi (saída real, ids trocados)', async () => {
  const phone = await wifiPhone();
  assert.equal(phone.connectionProperties.transportType, 'localNetwork');
  assert.equal(phone.connectionProperties.tunnelState, 'disconnected');
  assert.equal(localHostnameOf(phone), 'iPhone-Teste.local');
  assert.equal(localHostnameOf({ connectionProperties: {} }), undefined);
});

test('o endereço do túnel do CoreDevice vale só com o túnel conectado (o caminho que não depende da rede local nem da VPN)', async () => {
  const phone = await wifiPhone();
  assert.equal(tunnelAddressOf(phone), undefined);
  assert.equal(tunnelAddressOf({ connectionProperties: { tunnelState: 'connected', tunnelIPAddress: 'fd12:3456:789a::1' } }), 'fd12:3456:789a::1');
  assert.equal(tunnelAddressOf({ connectionProperties: { tunnelState: 'connected', tunnelIPAddress: 'nao-e-ip' } }), undefined);
  assert.equal(tunnelAddressOf(undefined), undefined);
});

test('alcança a porta do agente por TCP no endereço do nome Bonjour, sem endereço link-local', async t => {
  const server = net.createServer(socket => socket.end('HTTP/1.1 200 OK\r\n\r\n'));
  await new Promise(done => server.listen(0, '127.0.0.1', done)); t.after(() => server.close());
  const asked = [];
  const resolve = async (name, options) => { asked.push([name, options.all]); return [{ address: 'fe80::1', family: 6 }, { address: '::1', family: 6 }, { address: '127.0.0.1', family: 4 }]; };
  const socket = await openNetworkPort({ hostname: 'iPhone-Teste.local', port: server.address().port, resolve });
  const body = await new Promise(done => socket.once('data', done));
  assert.match(String(body), /200 OK/);
  assert.deepEqual(asked, [['iPhone-Teste.local', true]]);
  socket.destroy();
});

const LAN = { address: '192.168.0.103', netmask: '255.255.255.0' };

test('VPN que captura a rede local: o IPv4 do iPhone é tentado primeiro, saindo do IPv4 local do Mac (provado num iPhone real)', async () => {
  const resolve = async () => [{ address: '2804:14d::2', family: 6 }, { address: '192.168.0.101', family: 4 }];
  const tried = [];
  const connect = async (address, port, timeoutMs, localAddress) => { tried.push([address, localAddress]); return { via: address }; };
  assert.deepEqual(await openNetworkPort({ hostname: 'x.local', port: 8100, resolve, connect, local: () => LAN }), { via: '192.168.0.101' });
  assert.deepEqual(tried, [['192.168.0.101', '192.168.0.103']]);
});

test('VPN ligada: a conexão ao endereço do túnel do iPhone sai da ponta do túnel no Mac, a única com rota até ele (provado num iPhone real)', async () => {
  const tried = [];
  const connect = async (address, port, timeoutMs, localAddress) => { tried.push([address, localAddress]); return { via: address }; };
  const interfaces = () => ({ en0: [{ family: 'IPv6', address: 'fdaa:1:2::5' }], utun4: undefined, utun5: [{ family: 'IPv6', address: 'fe80::1' }, { family: 'IPv6', address: 'fd12:3456:789a::2' }] });
  await openNetworkPort({ port: 8100, extra: () => ['fd12:3456:789a::1'], connect, local: () => LAN, interfaces });
  await openNetworkPort({ port: 8100, extra: () => ['fdbb:9:9::1'], connect, local: () => LAN, interfaces });
  assert.deepEqual(tried, [['fd12:3456:789a::1', 'fd12:3456:789a::2'], ['fdbb:9:9::1', undefined]]);
});

test('IPv6 e loopback nunca saem presos ao IPv4 local; sem rede local, nada é preso', async () => {
  const tried = [];
  const connect = async (address, port, timeoutMs, localAddress) => { tried.push([address, localAddress]); throw Object.assign(new Error(), { code: 'ECONNREFUSED' }); };
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, resolve: async () => [{ address: '127.0.0.1', family: 4 }, { address: '2804:14d::2', family: 6 }], connect, local: () => LAN }), { message: 'DEVICE_CONNECT_FAILED' });
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, resolve: async () => [{ address: '192.168.0.101', family: 4 }], connect, local: () => null }), { message: 'DEVICE_CONNECT_FAILED' });
  assert.deepEqual(tried, [['127.0.0.1', undefined], ['2804:14d::2', undefined], ['192.168.0.101', undefined]]);
});

test('IPv4 fora da rede local do Mac sai sem origem presa; origem que sumiu conta como aparelho não encontrado', async () => {
  const tried = [];
  const connect = async (address, port, timeoutMs, localAddress) => { tried.push([address, localAddress]); throw Object.assign(new Error(), { code: 'EADDRNOTAVAIL' }); };
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, resolve: async () => [{ address: '172.20.10.2', family: 4 }, { address: '192.168.0.101', family: 4 }], connect, local: () => LAN }), { message: 'DEVICE_NOT_CONNECTED' });
  assert.deepEqual(tried, [['172.20.10.2', undefined], ['192.168.0.101', '192.168.0.103']]);
});

test('sem nome na rede, ou com nome que não resolve, o aparelho não foi encontrado (DEVICE_NOT_CONNECTED)', async () => {
  await assert.rejects(openNetworkPort({ hostname: undefined, port: 8100 }), { message: 'DEVICE_NOT_CONNECTED' });
  await assert.rejects(openNetworkPort({ hostname: 'nao-existe.invalid', port: 8100 }), { message: 'DEVICE_NOT_CONNECTED' });
});

test('porta fechada (recusa real) e aparelho que não responde (prazo) são DEVICE_CONNECT_FAILED: o agente ainda não abriu', async () => {
  const closed = net.createServer(); await new Promise(done => closed.listen(0, '127.0.0.1', done));
  const { port } = closed.address(); await new Promise(done => closed.close(done));
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port, ...await loopback() }), { message: 'DEVICE_CONNECT_FAILED' });
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, timeoutMs: 50, ...await loopback(), connect: (host, p, timeoutMs) => new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), timeoutMs)) }), { message: 'DEVICE_CONNECT_FAILED' });
});

test('sem rota até o aparelho (EHOSTUNREACH) também é DEVICE_NOT_CONNECTED', async () => {
  const connect = async () => { throw Object.assign(new Error('no route'), { code: 'EHOSTUNREACH' }); };
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, ...await loopback(), connect }), { message: 'DEVICE_NOT_CONNECTED' });
});

test('escolha do caminho: cabo quando o usbmux tem o aparelho; Wi-Fi quando não tem; DEVICE_NOT_CONNECTED só se nenhum acha', async () => {
  const usbStream = { via: 'usb' }, netStream = { via: 'net' };
  const calls = [];
  const usb = result => async () => { calls.push('usb'); if (result instanceof Error) throw result; return result; };
  const network = result => async () => { calls.push('net'); if (result instanceof Error) throw result; return result; };
  assert.equal(await openDeviceStream({ usb: usb(usbStream), network: network(netStream) }), usbStream);
  assert.deepEqual(calls.splice(0), ['usb']);
  assert.equal(await openDeviceStream({ usb: usb(new Error('DEVICE_NOT_CONNECTED')), network: network(netStream) }), netStream);
  assert.deepEqual(calls.splice(0), ['usb', 'net']);
  await assert.rejects(openDeviceStream({ usb: usb(new Error('DEVICE_NOT_CONNECTED')), network: network(new Error('DEVICE_NOT_CONNECTED')) }), { message: 'DEVICE_NOT_CONNECTED' });
  await assert.rejects(openDeviceStream({ usb: usb(new Error('DEVICE_CONNECT_FAILED')), network: network(netStream) }), { message: 'DEVICE_CONNECT_FAILED' });
  assert.deepEqual(calls.splice(0), ['usb', 'net', 'usb']);
});

test('nesta máquina, o nome Bonjour do iPhone ligado só por Wi-Fi resolve por mDNS (opt-in: MR_E2E_IOS_DEVICE_HOSTNAME)', { skip: !process.env.MR_E2E_IOS_DEVICE_HOSTNAME }, async () => {
  await assert.rejects(openNetworkPort({ hostname: process.env.MR_E2E_IOS_DEVICE_HOSTNAME, port: 1, timeoutMs: 1500 }), { message: /DEVICE_CONNECT_FAILED|DEVICE_NOT_CONNECTED/ });
});

test('um endereço sem rota e outro que recusa: o aparelho está na rede, só o agente não abriu (DEVICE_CONNECT_FAILED)', async () => {
  const resolve = async () => [{ address: '192.0.2.1', family: 4 }, { address: '2001:db8::1', family: 6 }];
  const connect = async address => { throw Object.assign(new Error(address), { code: address.includes(':') ? 'EHOSTUNREACH' : 'ECONNREFUSED' }); };
  await assert.rejects(openNetworkPort({ hostname: 'x.local', port: 8100, resolve, connect, local: () => null }), { message: 'DEVICE_CONNECT_FAILED' });
});

test('o endereço em que a rota viu o iPhone vem antes dos do nome', async () => {
  const tried = [];
  const connect = async address => { tried.push(address); return { via: address }; };
  const stream = await openNetworkPort({ hostname: 'x.local', port: 8100, resolve: async () => [{ address: '192.168.0.5', family: 4 }],
    extra: () => ['::ffff:127.0.0.1', '2804:14d::8a2', 'fe80::1'], connect, local: () => null });
  assert.deepEqual(stream, { via: '2804:14d::8a2' });
  assert.deepEqual(tried, ['2804:14d::8a2']);
});

test('o nome é resolvido uma vez e reaproveitado em todas as conexões encaminhadas; se o aparelho mudou de endereço, pergunta de novo', async () => {
  let lookups = 0;
  let current = '192.168.0.5';
  const resolve = async () => { lookups += 1; return [{ address: current, family: 4 }]; };
  const connect = async address => { if (address !== current) throw Object.assign(new Error(address), { code: 'EHOSTUNREACH' }); return { via: address }; };
  const open = () => openNetworkPort({ hostname: 'cache.local', port: 8100, resolve, connect, local: () => null });
  await Promise.all([open(), open(), open()]);
  await open();
  assert.equal(lookups, 1);
  current = '192.168.0.9';
  assert.deepEqual(await open(), { via: '192.168.0.9' });
  assert.equal(lookups, 2);
});
