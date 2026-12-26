import test from 'node:test';
import assert from 'node:assert/strict';
import { createIphonePath } from '../../../../../../../src/contexts/devices/infrastructure/ios/device/socket/iphone-path.mjs';
import { RunnerError } from '../../../../../../../src/shared/domain/errors/errors.mjs';

const absent = async () => { throw new Error('DEVICE_NOT_CONNECTED'); };
const settle = () => new Promise(resolve => setImmediate(resolve));
const phone = extra => ({ udid: 'U1', hostname: 'iPhone-Teste.local', tunnel: undefined, reachable: true, ...extra });
/** A network where only the addresses in `open` answer; everything else has no route, as with a VPN or without the Local Network permission. */
const only = open => async ({ port, extra }) => {
  const address = extra().find(item => open.includes(item));
  if (!address) throw new Error('DEVICE_NOT_CONNECTED');
  return `${address}:${port}`;
};

test('iPhone que o Mac enxerga, com o túnel ainda subindo: não é "não encontrado", e a tentativa seguinte entra pelo túnel novo', async () => {
  const path = createIphonePath({ hardware: phone(), read: async () => phone({ tunnel: 'fd00::1' }), usb: absent, network: only(['fd00::1']) });
  await assert.rejects(path.open(8100), { message: 'DEVICE_CONNECT_FAILED' });
  await settle();
  assert.equal(await path.open(8100), 'fd00::1:8100');
});

test('o túnel que trocou de endereço é lido de novo mesmo quando o antigo só não responde', async () => {
  const network = async options => { if (options.extra().includes('fd00::1')) throw new Error('DEVICE_CONNECT_FAILED'); return only(['fd00::2'])(options); };
  const path = createIphonePath({ hardware: phone({ tunnel: 'fd00::1' }), read: async () => phone({ tunnel: 'fd00::2' }), usb: absent, network });
  await assert.rejects(path.open(8100), { message: 'DEVICE_CONNECT_FAILED' });
  await settle();
  assert.equal(await path.open(8100), 'fd00::2:8100');
});

test('iPhone que saiu da lista do Mac, ou que o Mac diz não alcançar, é não encontrado; leitura que falha não muda o que se sabia', async () => {
  for (const [read, message] of [
    [async () => { throw new RunnerError('DEVICE_UNREACHABLE'); }, 'DEVICE_NOT_CONNECTED'],
    [async () => phone({ reachable: false }), 'DEVICE_NOT_CONNECTED'],
    [async () => { throw new Error('devicectl caiu'); }, 'DEVICE_CONNECT_FAILED'],
  ]) {
    const path = createIphonePath({ hardware: phone(), read, usb: absent, network: absent });
    await assert.rejects(path.open(8100));
    await settle();
    await assert.rejects(path.open(8100), { message });
  }
});

test('falhas seguidas não consultam o Mac a cada uma: uma leitura por vez, com intervalo', async () => {
  let reads = 0, clock = 0;
  const path = createIphonePath({ hardware: phone(), read: async () => { reads++; return phone(); }, usb: absent, network: absent, now: () => clock });
  for (let i = 0; i < 5; i++) { await path.open(8100).catch(() => {}); await settle(); }
  assert.equal(reads, 1);
  clock = 1000;
  await path.open(8100).catch(() => {});
  assert.equal(reads, 2);
});

test('com cabo vai pelo cabo; sem cabo tenta túnel, endereço anunciado e os já vistos, nesta ordem', async () => {
  let tried;
  const parts = { hardware: phone({ tunnel: 'fd00::1' }), read: async () => phone(), peers: () => ['192.168.0.9'] };
  assert.equal(await createIphonePath({ ...parts, usb: async ({ udid, port }) => `${udid}:${port}`, network: absent }).open(8100), 'U1:8100');
  await createIphonePath({ ...parts, usb: absent, network: async ({ extra }) => { tried = extra(); return 'ok'; } }).open(8100, () => ['192.168.0.5']);
  assert.deepEqual(tried, ['fd00::1', '192.168.0.5', '192.168.0.9']);
});
