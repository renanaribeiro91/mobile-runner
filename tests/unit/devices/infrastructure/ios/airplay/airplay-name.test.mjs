import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import test from 'node:test';
import { announcement, askedIn } from '../../../../../../src/contexts/devices/infrastructure/connection/network/mdns-packet.mjs';
import { forgetEars, mdnsEars } from '../../../../../../src/contexts/devices/infrastructure/connection/network/mdns-ears.mjs';
import { receiverIdentity, servicesOf } from '../../../../../../src/contexts/devices/infrastructure/ios/airplay/identity/airplay-identity.mjs';
import { freeName, watchReceiverName } from '../../../../../../src/contexts/devices/infrastructure/ios/airplay/identity/airplay-name.mjs';

const until = async check => { for (let i = 0; i < 400; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); } assert.fail('não aconteceu a tempo'); };
const packetOf = (mac, name, seconds) => announcement({ services: Object.values(servicesOf({ ...receiverIdentity(), mac, name })), host: 'outro', address: '192.168.0.9', port: 7000, seconds });

test('o iPhone lista só o nome do produto; o segundo na mesma rede ganha número', () => {
  assert.equal(receiverIdentity({ hostname: 'MAC123456.local', user: 'ana' }).name, 'Mobile Runner');
  assert.equal(freeName(['TV da sala']), 'Mobile Runner');
  assert.equal(freeName(['Mobile Runner', 'Mobile Runner 2']), 'Mobile Runner 3');
});

async function network(t, answer) {
  const other = createSocket('udp4');
  await new Promise(resolve => other.bind(0, '127.0.0.1', resolve));
  let asker;
  other.on('message', (packet, { port }) => { asker = port; if (askedIn(packet).includes('_raop._tcp.local') && answer) other.send(answer, port, '127.0.0.1'); });
  const to = { host: '127.0.0.1', port: other.address().port }, names = [];
  t.after(() => { forgetEars(mdnsEars('127.0.0.1', to)); other.close(); });
  const start = mac => { const { stop } = watchReceiverName({ mac, to, address: () => '127.0.0.1', waitMs: 80, onName: name => names.push(name) }); t.after(stop); };
  return { names, start, say: packet => other.send(packet, asker, '127.0.0.1') };
}

test('quem chega depois pergunta antes de se anunciar e usa o próximo nome livre', async t => {
  const { names, start } = await network(t, packetOf('02:00:00:00:00:01', 'Mobile Runner'));
  start('02:00:00:00:00:02');
  await until(() => names.length);
  assert.deepEqual(names, ['Mobile Runner 2']);
});

test('dois com o mesmo nome que se encontram depois: só o de endereço maior muda, e o próprio anúncio não conta', async t => {
  const { names, start, say } = await network(t);
  start('02:00:00:00:00:05');
  await until(() => names.length);
  say(packetOf('02:00:00:00:00:05', 'Mobile Runner'));
  say(packetOf('02:00:00:00:00:09', 'Mobile Runner'));
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(names, ['Mobile Runner']);
  say(packetOf('02:00:00:00:00:01', 'Mobile Runner'));
  await until(() => names.length === 2);
  assert.deepEqual(names, ['Mobile Runner', 'Mobile Runner 2']);
});
