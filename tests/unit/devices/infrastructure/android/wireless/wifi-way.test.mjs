import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { dropBrokenWays, leaveThrough, overWifi } from '../../../../../../src/contexts/devices/infrastructure/android/wireless/wifi-way.mjs';
import { openNetworkPort } from '../../../../../../src/contexts/devices/infrastructure/connection/network/device-network.mjs';

const talk = address => new Promise((resolve, reject) => {
  const [host, port] = address.split(':'), socket = net.connect({ host, port: Number(port) });
  socket.on('data', data => { resolve(String(data)); socket.destroy(); }); socket.on('error', reject); socket.write('oi');
});

/** A phone that answers behind the bridge while `up`; adb reaches it directly only when `direct`. */
async function network(t, { direct = false, up = true, vpn = false } = {}) {
  const phone = net.createServer(socket => socket.pipe(socket)); await new Promise(done => phone.listen(0, '127.0.0.1', done)); t.after(() => phone.close());
  const state = { up }, left = [], tried = [];
  leaveThrough({ connect: (host, port, _ms, from) => {
    left.push([host, port, from]);
    return state.up ? new Promise(done => { const socket = net.connect(phone.address().port, '127.0.0.1', () => done(socket)); }) : Promise.reject(Object.assign(new Error('EHOSTUNREACH'), { code: 'EHOSTUNREACH' }));
  } });
  const deps = { taken: async () => vpn, network: options => openNetworkPort({ ...options, local: () => ({ address: '192.168.0.20', netmask: '255.255.255.0' }) }) };
  const attempt = async address => { tried.push(address); return address.startsWith('127.') ? 'done' : direct ? 'done' : 'unreachable'; };
  return { state, left, tried, reach: (address, use = attempt) => overWifi(address, use, deps) };
}

test('o adb fala direto com o celular quando alcança, sem ponte nenhuma no meio', async t => {
  const near = await network(t, { direct: true });
  assert.deepEqual(await near.reach('192.168.0.6:41000'), { result: 'done', at: '192.168.0.6:41000' });
  assert.deepEqual(near.left, []);
});

test('com VPN, o adb fala com uma porta deste computador e a conexão sai pelo endereço dele no Wi-Fi do celular', async t => {
  const near = await network(t);
  const { result, at } = await near.reach('192.168.0.7:41000');
  assert.equal(result, 'done');
  assert.match(at, /^127\.0\.0\.1:\d+$/);
  assert.equal(await talk(at), 'oi');
  assert.deepEqual(near.left[0], ['192.168.0.7', 41000, '192.168.0.20']);
  assert.equal((await near.reach('192.168.0.7:41000')).at, at, 'o mesmo celular mantém o mesmo caminho');
  assert.equal(near.tried.at(-1), at, 'o caminho que já funcionou é o primeiro');
});

test('com a VPN no caminho a ponte vem primeiro: o adb nem tenta o caminho que não responde', async t => {
  const near = await network(t, { vpn: true });
  const { result, at } = await near.reach('192.168.0.11:41000');
  assert.equal(result, 'done');
  assert.deepEqual(near.tried, [at]);
});

test('o celular que nem a ponte alcança nunca vira uma ponte na lista do adb', async t => {
  const near = await network(t, { up: false });
  assert.deepEqual(await near.reach('192.168.0.8:41000'), { result: 'unreachable' });
  assert.deepEqual(near.tried, ['192.168.0.8:41000']);
});

test('quem respondeu que não é não é chamado de novo pela ponte', async t => {
  const near = await network(t);
  assert.deepEqual(await near.reach('192.168.0.9:41000', async () => 'refused'), { result: 'refused' });
  assert.deepEqual(near.left, []);
});

test('a ponte que o adb perdeu sai da lista dele e é aberta de novo quando o celular volta', async t => {
  const near = await network(t), gone = [];
  const { at } = await near.reach('192.168.0.10:41000');
  await dropBrokenWays(async () => `List\n${at}\tdevice\n`, async address => { gone.push(address); });
  assert.deepEqual(gone, []);
  await dropBrokenWays(async () => `List\n${at}\toffline\n127.0.0.1:1\toffline\n`, async address => { gone.push(address); });
  assert.deepEqual(gone, [at], 'só o que o Runner abriu');
  await assert.rejects(talk(at));
  assert.equal((await near.reach('192.168.0.10:41000')).result, 'done');
});
