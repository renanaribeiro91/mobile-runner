import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import test from 'node:test';
import { announcedIn, hearPhones } from '../../../../../../src/contexts/devices/infrastructure/android/wireless/wireless-announcements.mjs';

const label = text => Buffer.concat([Buffer.from([text.length]), Buffer.from(text)]);
const number = (value, size) => { const bytes = Buffer.alloc(size); bytes.writeUIntBE(value, 0, size); return bytes; };
/** An answer as a phone gives it: the service's name once, and the record of the phone pointing back to it. */
function answer(service, name, port, ttl = 120) {
  const header = Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 2, 0, 0, 0, 0]);
  const owner = Buffer.concat([label(service), label('_tcp'), label('local'), Buffer.from([0])]);
  const instance = Buffer.concat([label(name), Buffer.from([0xc0, 12])]);
  const pointer = Buffer.concat([owner, number(12, 2), number(1, 2), number(ttl, 4), number(instance.length, 2), instance]);
  const target = Buffer.concat([label('Android'), Buffer.from([0])]);
  return Buffer.concat([header, pointer, instance, number(33, 2), number(1, 2), number(ttl, 4), number(6 + target.length, 2), number(0, 4), number(port, 2), target]);
}

test('a resposta do celular diz o nome, a porta e se ele mostra código; despedida e pacote estranho não dizem nada', () => {
  assert.deepEqual(announcedIn(answer('_adb-tls-connect', 'adb-A-x', 41000), '10.0.0.7'), { connect: [{ name: 'adb-A-x', address: '10.0.0.7:41000' }], pairing: [] });
  assert.deepEqual(announcedIn(answer('_adb-tls-pairing', 'adb-A', 37000), '10.0.0.7').pairing, [{ name: 'adb-A', address: '10.0.0.7:37000' }]);
  const none = { connect: [], pairing: [] };
  assert.deepEqual(announcedIn(answer('_adb-tls-connect', 'adb-A', 41000, 0), '10.0.0.7'), none);
  assert.deepEqual(announcedIn(answer('_airplay', 'TV', 7000), '10.0.0.9'), none);
  for (const packet of [Buffer.alloc(0), Buffer.from('nada disso'), answer('_adb-tls-connect', 'adb-A', 41000).subarray(0, 60), Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]), Buffer.from([0xc0, 12])])]) assert.deepEqual(announcedIn(packet, '10.0.0.7'), none);
});

test('pergunta de novo a quem não respondeu à primeira e entrega sem esperar o tempo todo', async t => {
  const phone = createSocket('udp4');
  let asked = 0;
  phone.on('message', (_packet, from) => { if (++asked === 2) phone.send(answer('_adb-tls-connect', 'adb-A', 41000), from.port, from.address); });
  await new Promise(resolve => phone.bind(0, '127.0.0.1', resolve));
  t.after(() => phone.close());
  const started = Date.now();
  const heard = await hearPhones({ from: '127.0.0.1', to: { host: '127.0.0.1', port: phone.address().port } });
  assert.deepEqual(heard.connect, [{ name: 'adb-A', address: '127.0.0.1:41000' }]);
  assert.ok(Date.now() - started < 1500);
});

test('celular que ignora a pergunta à rede toda responde à pergunta feita direto a ele', async t => {
  const phone = createSocket('udp4');
  phone.on('message', (_packet, from) => phone.send(answer('_adb-tls-connect', 'adb-A', 41000), from.port, from.address));
  await new Promise(resolve => phone.bind(0, '127.0.0.1', resolve));
  t.after(() => phone.close());
  // Nobody listens at the address that stands for the whole network.
  const heard = await hearPhones({ from: '127.0.0.1', to: { host: '127.0.0.2', port: phone.address().port }, known: async () => ['127.0.0.1'] });
  assert.deepEqual(heard.connect.map(item => item.name), ['adb-A']);
});

test('procurar de novo usa a mesma escuta, e um endereço novo do computador abre outra', async t => {
  const phone = createSocket('udp4'), askers = new Set();
  phone.on('message', (_packet, from) => { askers.add(from.port); phone.send(answer('_adb-tls-connect', 'adb-A', 41000), from.port, from.address); });
  await new Promise(resolve => phone.bind(0, '0.0.0.0', resolve));
  t.after(() => phone.close());
  const to = { host: '127.0.0.1', port: phone.address().port };
  for (let look = 0; look < 3; look++) assert.equal((await hearPhones({ from: '127.0.0.1', to })).connect.length, 1);
  assert.equal(askers.size, 1);
  assert.equal((await hearPhones({ from: '0.0.0.0', to })).connect.length, 1);
  assert.equal(askers.size, 2);
});
