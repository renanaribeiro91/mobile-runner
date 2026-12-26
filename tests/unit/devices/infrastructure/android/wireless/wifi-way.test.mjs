import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { leaveThrough, wifiWay } from '../../../../../../src/contexts/devices/infrastructure/android/wireless/wifi-way.mjs';
import { openNetworkPort } from '../../../../../../src/contexts/devices/infrastructure/connection/network/device-network.mjs';

const talk = address => new Promise((resolve, reject) => {
  const [host, port] = address.split(':'), socket = net.connect({ host, port: Number(port) });
  socket.on('data', data => { resolve(String(data)); socket.destroy(); }); socket.on('error', reject); socket.write('oi');
});

test('com VPN, o adb fala com uma porta deste computador e a conexão sai pelo endereço dele no Wi-Fi do celular', async t => {
  const phone = net.createServer(socket => socket.pipe(socket)); await new Promise(done => phone.listen(0, '127.0.0.1', done)); t.after(() => phone.close());
  const left = [];
  leaveThrough({ connect: (host, port, _ms, from) => { left.push([host, port, from]); return new Promise(done => { const socket = net.connect(phone.address().port, '127.0.0.1', () => done(socket)); }); } });
  const network = options => openNetworkPort({ ...options, local: () => ({ address: '192.168.0.20', netmask: '255.255.255.0' }) });
  const address = await wifiWay('192.168.0.7:41000', { network });
  assert.match(address, /^127\.0\.0\.1:\d+$/);
  assert.equal(await talk(address), 'oi');
  assert.deepEqual(left, [['192.168.0.7', 41000, '192.168.0.20']]);
  assert.equal(await wifiWay('192.168.0.7:41000', { network }), address, 'o mesmo celular mantém o mesmo caminho');
});
